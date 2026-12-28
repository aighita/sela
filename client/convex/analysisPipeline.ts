import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import { env, internalQuery, query } from "./_generated/server";
import { internalMutation, mutation } from "./functions";
import { analysisPayload, validateAnalysis } from "./library";
import { syncEmbedding, validateEmbedding } from "./embedding";
import { r2 } from "./r2";

export function requireIngest(secret: string) {
  if (!env.ANALYSIS_INGEST_SECRET || secret !== env.ANALYSIS_INGEST_SECRET) throw new ConvexError("Ingestion is not authorized");
}
export const callbackResult = v.union(
  v.object({ status: v.literal("ready"), analysis: analysisPayload, waveform: v.array(v.number()), waveformHash: v.string() }),
  v.object({ status: v.literal("failed"), error: v.string(), code: v.string() }),
);

export const pump = internalMutation({
  args: {},
  handler: async ctx => {
    let control = await ctx.db.query("analysisControl").withIndex("by_name", q => q.eq("name", "primary")).unique();
    if (!control) {
      const id = await ctx.db.insert("analysisControl", { name: "primary", paused: false });
      control = (await ctx.db.get("analysisControl", id))!;
    }
    // The singleton read+write serializes competing triggers in one transaction.
    if (control.paused || control.activeId) return null;
    const file = await ctx.db.query("audioFiles").withIndex("by_analysisMode_and_status", q => q.eq("analysisMode", "callback").eq("status", "uploaded")).first();
    if (!file) return null;
    if (!file.sourceHash) throw new ConvexError("Uploaded file has no verified checksum");
    const jobId = await ctx.db.insert("analysisAttempts", { assetId: file._id, objectKey: file.objectKey,
      filename: file.filename, sourceHash: file.sourceHash, token: crypto.randomUUID() + crypto.randomUUID(), state: "active" });
    await ctx.db.patch("analysisControl", control._id, { activeId: jobId, error: undefined });
    await ctx.db.patch("audioFiles", file._id, { status: "analyzing", error: undefined });
    await ctx.scheduler.runAfter(0, internal.analysisDispatch.dispatch, { jobId });
    await ctx.scheduler.runAfter(30000, internal.analysisPipeline.tick, { jobId });
    return jobId;
  },
});

// A transactionally self-rescheduling mutation is the durable watchdog. An
// action crash or ambiguous network timeout cannot lose the reconciliation loop.
export const tick = internalMutation({
  args: { jobId: v.id("analysisAttempts") },
  handler: async (ctx, { jobId }) => {
    const control = await ctx.db.query("analysisControl").withIndex("by_name", q => q.eq("name", "primary")).unique();
    const job = await ctx.db.get("analysisAttempts", jobId);
    if (control?.activeId !== jobId || job?.state !== "active") return null;
    await ctx.scheduler.runAfter(0, internal.analysisDispatch.dispatch, { jobId });
    await ctx.scheduler.runAfter(30000, internal.analysisPipeline.tick, { jobId });
    return null;
  },
});

export const current = internalQuery({
  args: { jobId: v.id("analysisAttempts"), token: v.optional(v.string()) },
  handler: async (ctx, { jobId, token }) => {
    const job = await ctx.db.get("analysisAttempts", jobId);
    if (!job || (token !== undefined && job.token !== token)) throw new ConvexError("Invalid callback capability");
    const control = await ctx.db.query("analysisControl").withIndex("by_name", q => q.eq("name", "primary")).unique();
    return { job, active: control?.activeId === jobId && job.state === "active" };
  },
});

export const complete = internalMutation({
  args: { jobId: v.id("analysisAttempts"), token: v.string(), result: callbackResult },
  handler: async (ctx, { jobId, token, result }) => {
    const job = await ctx.db.get("analysisAttempts", jobId);
    if (!job || job.token !== token) throw new ConvexError("Invalid callback capability");
    const control = await ctx.db.query("analysisControl").withIndex("by_name", q => q.eq("name", "primary")).unique();
    if (job.state !== "active" || control?.activeId !== jobId) return { accepted: true, duplicate: true };
    const file = await ctx.db.get("audioFiles", job.assetId);
    if (file && (file.analysisMode !== "callback" || file.status !== "analyzing" || file.sourceHash !== job.sourceHash)) throw new ConvexError("File changed during analysis");
    if (file && result.status === "ready") {
      validateAnalysis(result.analysis, result.waveform);
      if (!result.analysis.embedding) throw new ConvexError("Missing embedding");
      validateEmbedding(result.analysis.embedding);
      if (result.analysis.source.durationSeconds <= 0 || result.analysis.source.durationSeconds > 600 || result.analysis.artifacts.waveform !== `${job.objectKey}.waveform.json`) throw new ConvexError("Invalid analysis artifacts or duration");
      const analysisId = file.analysisId ?? await ctx.db.insert("analysis", { ...result.analysis, assetId: file._id });
      if (file.analysisId) await ctx.db.replace("analysis", analysisId, { ...result.analysis, assetId: file._id });
      await syncEmbedding(ctx, file._id, result.analysis.embedding);
      await ctx.db.patch("audioFiles", file._id, { analysisId, waveform: result.waveform, status: "ready", visibility: "public", error: undefined });
    } else if (file && result.status === "failed") {
      await ctx.db.patch("audioFiles", file._id, { status: "failed", visibility: "private", error: result.error.slice(0, 300) });
    } else if (!file) {
      // Deletion while analyzing must not resurrect the file or leave a late PUT.
      await r2.deleteObject(ctx, job.objectKey);
      await r2.deleteObject(ctx, `${job.objectKey}.waveform.json`);
    }
    await ctx.db.patch("analysisAttempts", jobId, { state: result.status === "ready" ? "complete" : "failed", completedAt: Date.now(), ...(result.status === "failed" ? { error: result.error.slice(0, 300) } : {}) });
    const pause = result.status === "failed" && ["EMBEDDING_FAILED", "ANALYSIS_FAILED", "R2_DOWNLOAD_FAILED"].includes(result.code);
    await ctx.db.patch("analysisControl", control._id, { activeId: undefined, paused: pause || control.paused, error: pause ? "Worker analysis or storage failed. Fix the worker/storage, then resume ingestion." : undefined });
    // Clearing the active slot triggers exactly the next pending file.
    return { accepted: true, duplicate: false };
  },
});

export const resume = mutation({
  args: { secret: v.string() },
  handler: async (ctx, { secret }) => {
    requireIngest(secret);
    const control = await ctx.db.query("analysisControl").withIndex("by_name", q => q.eq("name", "primary")).unique();
    if (control) await ctx.db.patch("analysisControl", control._id, { paused: false, error: undefined });
    await ctx.scheduler.runAfter(0, internal.analysisPipeline.pump, {});
    return null;
  },
});
export const status = query({
  args: { secret: v.string(), keys: v.array(v.string()) },
  handler: async (ctx, { secret, keys }) => {
    requireIngest(secret);
    if (keys.length > 50) throw new ConvexError("Request at most 50 files");
    const control = await ctx.db.query("analysisControl").withIndex("by_name", q => q.eq("name", "primary")).unique();
    const files = await Promise.all(keys.map(async key => {
      const file = await ctx.db.query("audioFiles").withIndex("by_objectKey", q => q.eq("objectKey", key)).unique();
      const index = file ? await ctx.db.query("audioEmbeddings").withIndex("by_assetId", q => q.eq("assetId", file._id)).unique() : null;
      return { key, status: file ? file.status ?? "reserved" : "missing", indexed: !!index, error: file?.error ?? null };
    }));
    return { paused: control?.paused ?? false, error: control?.error ?? null, active: !!control?.activeId, files };
  },
});
