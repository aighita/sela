import { getAuthUserId } from "@convex-dev/auth/server";
import { vOnCompleteValidator, type WorkId } from "@convex-dev/workpool";
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import { query, mutation, internalMutation, internalQuery, env, type MutationCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { melodyValidator, validateMelody, MELODY_VERSION } from "./melody";
import { melodyPool } from "./melodyPool";
import { toSample } from "./library";
import { isSearching } from "./melodyJobState";

export const melodyHit = v.object({ id: v.id("audioFiles"), distance: v.number(), startSeconds: v.number(), endSeconds: v.number(), transposeSemitones: v.number() });

async function enqueue(ctx: MutationCtx, jobId: Id<"melodySearches">, step: number) {
  const workId = await melodyPool.enqueueAction(ctx, internal.melodyJobActions.step, { jobId, step }, {
    onComplete: internal.melodyJobs.onComplete, context: { jobId, step },
  });
  await ctx.db.patch("melodySearches", jobId, { workId });
}

export const start = mutation({
  args: { objectKey: v.string() },
  handler: async (ctx, { objectKey }): Promise<Id<"melodySearches">> => {
    const ownerId = await getAuthUserId(ctx);
    if (!ownerId) throw new ConvexError("Sign in to search by melody");
    if (!env.ANALYSIS_WORKER_URL?.startsWith("https://") || !env.WORKER_API_KEY) throw new ConvexError("Configure a public HTTPS ANALYSIS_WORKER_URL and WORKER_API_KEY in Convex");
    const file = await ctx.db.query("audioFiles").withIndex("by_objectKey", q => q.eq("objectKey", objectKey)).unique();
    if (!file || file.ownerId !== ownerId || !/^queries\/hum\/[0-9a-f-]{36}\.wav$/.test(objectKey)) throw new ConvexError("Recording not found");
    // Only the latest job can be active; creation and this check are atomic.
    const previous = await ctx.db.query("melodySearches").withIndex("by_ownerId", q => q.eq("ownerId", ownerId)).order("desc").first();
    if (previous?.objectKey === objectKey) return previous._id;
    if (previous && isSearching(previous.status)) throw new ConvexError("Cancel your current melody search before starting another");
    const jobId = await ctx.db.insert("melodySearches", { ownerId, objectKey, status: "queued", step: 0, searched: 0, cursor: null, hits: [], expiresAt: Date.now() + 15 * 60_000 });
    await enqueue(ctx, jobId, 0);
    await ctx.scheduler.runAfter(15 * 60_000, internal.melodyJobs.expire, { jobId });
    await ctx.scheduler.runAfter(24 * 60 * 60_000, internal.melodyJobs.purge, { jobId });
    return jobId;
  },
});

export const latest = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return null;
    const job = await ctx.db.query("melodySearches").withIndex("by_ownerId", q => q.eq("ownerId", userId)).order("desc").first();
    if (!job) return null;
    const matches = await Promise.all(job.hits.map(async hit => {
      const file = await ctx.db.get("audioFiles", hit.id);
      if (file?.visibility !== "public" || file.status !== "ready") return null;
      const indexed = await ctx.db.query("audioMelodies").withIndex("by_assetId", q => q.eq("assetId", hit.id)).unique();
      if (indexed?.version !== MELODY_VERSION) return null;
      const sample = await toSample(ctx, file);
      return sample ? { sample, distance: hit.distance, startSeconds: Math.min(hit.startSeconds, sample.duration), endSeconds: Math.min(hit.endSeconds, sample.duration), transposeSemitones: hit.transposeSemitones } : null;
    }));
    // Never return recording keys, query contours or internal work identifiers.
    return { id: job._id, status: job.status, searched: job.searched, duration: job.duration ?? 0, error: job.error ?? null, matches: matches.filter(hit => hit !== null) };
  },
});

async function terminate(ctx: MutationCtx, job: Doc<"melodySearches">, status: "cancelled" | "failed", error?: string) {
  if (!isSearching(job.status)) return;
  await ctx.db.patch("melodySearches", job._id, { status, error, melody: undefined });
  if (job.workId) await melodyPool.cancel(ctx, job.workId as WorkId);
  await ctx.scheduler.runAfter(0, internal.r2.cleanupHumRecording, { key: job.objectKey });
}

export const cancel = mutation({
  args: { jobId: v.id("melodySearches") },
  handler: async (ctx, { jobId }) => {
    const job = await ctx.db.get("melodySearches", jobId);
    if (!job || job.ownerId !== await getAuthUserId(ctx)) throw new ConvexError("Search not found");
    await terminate(ctx, job, "cancelled");
  },
});

export const expire = internalMutation({
  args: { jobId: v.id("melodySearches") },
  handler: async (ctx, { jobId }) => {
    const job = await ctx.db.get("melodySearches", jobId);
    if (job) await terminate(ctx, job, "failed", "Search expired. Partial matches are retained; try again when the analyzer is available.");
  },
});

export const purge = internalMutation({
  args: { jobId: v.id("melodySearches") },
  handler: async (ctx, { jobId }) => {
    const job = await ctx.db.get("melodySearches", jobId);
    if (!job) return;
    await terminate(ctx, job, "cancelled");
    await ctx.db.delete("melodySearches", jobId);
  },
});

export const current = internalQuery({
  args: { jobId: v.id("melodySearches"), step: v.number() },
  handler: async (ctx, { jobId, step }) => {
    const job = await ctx.db.get("melodySearches", jobId);
    return job && isSearching(job.status) && job.step === step ? job : null;
  },
});

export const analyzing = internalMutation({
  args: { jobId: v.id("melodySearches") },
  handler: async (ctx, { jobId }) => {
    const job = await ctx.db.get("melodySearches", jobId);
    if (job?.status === "queued") await ctx.db.patch("melodySearches", jobId, { status: "analyzing" });
  },
});

export const page = internalQuery({
  args: { cursor: v.union(v.string(), v.null()) },
  handler: async (ctx, { cursor }) => {
    const batch = await ctx.db.query("audioMelodies").withIndex("by_version", q => q.eq("version", MELODY_VERSION)).paginate({ numItems: 10, cursor });
    const page = await Promise.all(batch.page.map(async row => {
      const file = await ctx.db.get("audioFiles", row.assetId);
      return file?.visibility === "public" && file.status === "ready" && row.melody.frames.length >= 8 ? { id: file._id, melody: row.melody } : null;
    }));
    return { page: page.filter(row => row !== null), isDone: batch.isDone, continueCursor: batch.continueCursor };
  },
});

export const checkpoint = internalMutation({
  args: { jobId: v.id("melodySearches"), step: v.number(), result: v.union(
    v.object({ kind: v.literal("analysis"), melody: melodyValidator, duration: v.number() }),
    v.object({ kind: v.literal("batch"), hits: v.array(melodyHit), searched: v.number(), cursor: v.union(v.string(), v.null()) }),
  ) },
  handler: async (ctx, { jobId, step, result }) => {
    const job = await ctx.db.get("melodySearches", jobId);
    if (!job || !isSearching(job.status) || job.step !== step) return;
    if (Date.now() >= job.expiresAt) { await terminate(ctx, job, "failed", "Search expired"); return; }
    if (result.kind === "analysis") {
      validateMelody(result.melody);
      if (result.melody.frames.length < 8 || result.melody.frames.length > 121 || !Number.isFinite(result.duration) || result.duration <= 0 || result.duration > 30.1) throw new ConvexError("Invalid query melody");
      await ctx.db.patch("melodySearches", jobId, { melody: result.melody, duration: result.duration, step: step + 1, status: "matching" });
      await ctx.scheduler.runAfter(0, internal.r2.cleanupHumRecording, { key: job.objectKey });
    } else {
      const hits = [...new Map([...job.hits, ...result.hits].sort((a, b) => b.distance - a.distance || a.id.localeCompare(b.id)).map(hit => [hit.id, hit])).values()]
        .sort((a, b) => a.distance - b.distance || a.id.localeCompare(b.id)).slice(0, 12);
      await ctx.db.patch("melodySearches", jobId, { hits, searched: job.searched + result.searched, cursor: result.cursor, step: step + 1,
        ...(result.cursor === null ? { status: "complete" as const, melody: undefined } : {}) });
      if (result.cursor === null) return;
    }
    await enqueue(ctx, jobId, step + 1);
  },
});

export const onComplete = internalMutation({
  args: vOnCompleteValidator(v.object({ jobId: v.id("melodySearches"), step: v.number() })),
  handler: async (ctx, { context, result }) => {
    if (result.kind === "success") return;
    const job = await ctx.db.get("melodySearches", context.jobId);
    if (!job || job.step !== context.step || !isSearching(job.status)) return;
    // No worker URLs, credentials or upstream response bodies in public errors.
    await terminate(ctx, job, "failed", result.kind === "canceled" ? "Search was cancelled" : "Melody search failed after retries. Check the analyzer connection or try a clearer melody.");
  },
});
