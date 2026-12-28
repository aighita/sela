import { getAuthUserId } from "@convex-dev/auth/server";
import { paginationOptsValidator } from "convex/server";
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import { env, query, type QueryCtx } from "./_generated/server";
import { internalMutation, mutation } from "./functions";
import type { Doc } from "./_generated/dataModel";
import { analysisFields } from "./schema";
import { r2 } from "./r2";
import { syncEmbedding, validateEmbedding } from "./embedding";

const canonicalFields = Object.fromEntries(Object.entries(analysisFields).filter(([key]) => key !== "assetId")) as Omit<typeof analysisFields, "assetId">;
export const analysisPayload = v.object(canonicalFields);
const category = v.union(v.literal("Drums"), v.literal("Bass"), v.literal("Keys"), v.literal("Textures"), v.literal("Tracks"), v.literal("Samples"));

function requireIngest(secret: string) {
  if (!env.ANALYSIS_INGEST_SECRET || secret !== env.ANALYSIS_INGEST_SECRET) throw new ConvexError("Analysis ingestion is not authorized");
}

export function validateAnalysis(analysis: unknown, waveform: number[]) {
  const visit = (value: unknown): void => {
    if (typeof value === "number" && !Number.isFinite(value)) throw new ConvexError("Non-finite analysis value");
    if (value && typeof value === "object") for (const nested of Object.values(value)) visit(nested);
  };
  visit(analysis);
  // Decoded, clipped audio can legitimately have peaks above 1. Preserve them.
  if (!waveform.length || waveform.length > 512 || waveform.some(point => !Number.isFinite(point) || point < 0)) throw new ConvexError("Invalid waveform");
}

export async function toSample(ctx: QueryCtx, file: Doc<"audioFiles">) {
  if (file.status !== "ready" || !file.analysisId) return null;
  const a = await ctx.db.get("analysis", file.analysisId);
  if (!a) return null;
  let uploader: { name: string; image: string | null } | undefined;
  if (file.ownerId) {
    const ownerId = file.ownerId;
    const [user, profile] = await Promise.all([
      ctx.db.get("users", ownerId),
      ctx.db.query("profiles").withIndex("by_userId", q => q.eq("userId", ownerId)).unique(),
    ]);
    const image = profile?.pictureId ? await ctx.storage.getUrl(profile.pictureId) : null;
    // Public cards expose only the chosen display name/picture, never email.
    uploader = { name: profile?.name || user?.name || "Sela member", image: image || user?.image || null };
  }
  return { id: file._id, name: file.name || file.filename, collection: file.collection || "Community samples",
    ...(uploader ? { uploader } : {}),
    category: file.category || "Samples" as const, duration: a.source.durationSeconds,
    artist: file.artist, license: file.license, sourceUrl: file.sourceUrl,
    waveform: file.waveform || [], audioUrl: `/api/sample-audio?key=${encodeURIComponent(file.objectKey)}`, previewKind: "original" as const,
    analysis: { analysisVersion: a.analysisVersion,
      rhythm: { bpm: a.rhythm.bpm, mapBpm: a.rhythm.mapBpm, onsetRate: a.rhythm.onsetRate },
      tonal: { pitchClass: a.tonal.pitchClass, mode: a.tonal.mode },
      dynamics: { integratedLufs: a.dynamics.integratedLufs, rmsMean: a.dynamics.rmsMean },
      spectral: { centroidMeanHz: a.spectral.centroidMeanHz },
      embedding: a.embedding } };
}

export const explore = query({
  args: { paginationOpts: paginationOptsValidator },
  handler: async (ctx, { paginationOpts }) => {
    const result = await ctx.db.query("audioFiles").withIndex("by_visibility_and_status", q => q.eq("visibility", "public").eq("status", "ready")).order("desc").paginate(paginationOpts);
    const samples = await Promise.all(result.page.map(file => toSample(ctx, file)));
    return { ...result, page: samples.filter(sample => sample !== null) };
  },
});

export const candidates = query({
  args: {},
  handler: async ctx => {
    const files = await ctx.db.query("audioFiles").withIndex("by_visibility_and_status", q => q.eq("visibility", "public").eq("status", "ready")).order("desc").take(256);
    const samples = await Promise.all(files.map(file => toSample(ctx, file)));
    return samples.filter(sample => sample !== null);
  },
});

export const saved = query({
  args: { ids: v.array(v.string()) },
  handler: async (ctx, { ids }) => {
    if (ids.length > 256) throw new ConvexError("Too many saved samples requested");
    const samples = await Promise.all(ids.map(async rawId => {
      const id = ctx.db.normalizeId("audioFiles", rawId);
      if (!id) return null;
      const file = await ctx.db.get("audioFiles", id);
      return file?.visibility === "public" ? toSample(ctx, file) : null;
    }));
    return samples.filter(sample => sample !== null);
  },
});

export const myUploads = query({
  args: {},
  handler: async ctx => {
    const ownerId = await getAuthUserId(ctx);
    if (!ownerId) return [];
    const files = await ctx.db.query("audioFiles").withIndex("by_ownerId", q => q.eq("ownerId", ownerId)).order("desc").take(100);
    return files.filter(file => !file.objectKey.startsWith("queries/")).map(file => ({ id: file._id, name: file.name || file.filename, status: file.status || "reserved", error: file.error }));
  },
});

export const mySamples = query({
  args: {},
  handler: async ctx => {
    const ownerId = await getAuthUserId(ctx);
    if (!ownerId) return [];
    const files = await ctx.db.query("audioFiles").withIndex("by_ownerId_and_status", q => q.eq("ownerId", ownerId).eq("status", "ready")).order("desc").take(100);
    const samples = await Promise.all(files.map(file => toSample(ctx, file)));
    return samples.filter(sample => sample !== null);
  },
});

export const reserveUpload = mutation({
  args: { filename: v.string(), category, name: v.string() },
  handler: async (ctx, args) => {
    const ownerId = await getAuthUserId(ctx);
    if (!ownerId) throw new ConvexError("Sign in to upload samples");
    if (!env.ANALYSIS_WORKER_URL || !env.WORKER_API_KEY) throw new ConvexError("Callback analysis is not configured on Convex");
    if (!args.filename || args.filename.length > 255 || /[\\/\x00-\x1f]/.test(args.filename)) throw new ConvexError("Invalid filename");
    const extension = args.filename.split(".").pop()?.toLowerCase();
    if (!extension || !["wav", "mp3", "flac", "m4a", "aac", "ogg", "opus"].includes(extension)) throw new ConvexError("Unsupported audio format");
    const name = args.name.trim();
    if (!name || name.length > 120) throw new ConvexError("Use a sample name between 1 and 120 characters");
    const key = `samples/${crypto.randomUUID()}.${extension}`;
    const upload = await r2.generateUploadUrl(key);
    const waveformUpload = await r2.generateUploadUrl(`${key}.waveform.json`);
    const id = await ctx.db.insert("audioFiles", { objectKey: key, filename: args.filename, ownerId, name, category: args.category, collection: "Community samples", status: "reserved", visibility: "private", analysisMode: "callback" });
    await ctx.scheduler.runAfter(20 * 60 * 1000, internal.library.cleanupUpload, { key });
    return { ...upload, id, waveformUrl: waveformUpload.url, waveformKey: waveformUpload.key };
  },
});

export const completeUpload = mutation({
  args: { key: v.string(), secret: v.string(), analysis: analysisPayload, waveform: v.array(v.number()) },
  handler: async (ctx, { key, secret, analysis, waveform }) => {
    requireIngest(secret);
    const ownerId = await getAuthUserId(ctx);
    const file = await ctx.db.query("audioFiles").withIndex("by_objectKey", q => q.eq("objectKey", key)).unique();
    if (!ownerId || !file || file.ownerId !== ownerId || file.analysisMode === "callback" || file.status !== "analyzing" || !key.startsWith("samples/")) throw new ConvexError("Sample not found or not awaiting synchronous analysis");
    validateAnalysis(analysis, waveform);
    if (!analysis.embedding) throw new ConvexError("Audio embedding is required before publication. Enable CLAP on the worker.");
    validateEmbedding(analysis.embedding);
    if (analysis.artifacts.waveform !== `${key}.waveform.json`) throw new ConvexError("Invalid waveform artifact key");
    if (analysis.source.durationSeconds <= 0 || analysis.source.durationSeconds > 600) throw new ConvexError("Sample duration must be at most 10 minutes");
    const analysisId = await ctx.db.insert("analysis", { ...analysis, assetId: file._id });
    await ctx.db.patch("audioFiles", file._id, { analysisId, waveform, status: "ready", visibility: "public" });
    await syncEmbedding(ctx, file._id, analysis.embedding);
    return file._id;
  },
});

export const failUpload = mutation({
  args: { key: v.string() },
  handler: async (ctx, { key }) => {
    const ownerId = await getAuthUserId(ctx);
    const file = await ctx.db.query("audioFiles").withIndex("by_objectKey", q => q.eq("objectKey", key)).unique();
    if (!ownerId || !file || file.ownerId !== ownerId || !key.startsWith("samples/") || file.status === "ready" || (file.analysisMode === "callback" && file.status !== "reserved")) throw new ConvexError("Sample not found or access denied");
    await r2.deleteObject(ctx, key);
    await r2.deleteObject(ctx, `${key}.waveform.json`);
    await ctx.db.patch("audioFiles", file._id, { status: "failed", visibility: "private", error: "Upload or analysis failed. Please upload the file again." });
  },
});

export const deleteSample = mutation({
  args: { id: v.id("audioFiles") },
  handler: async (ctx, { id }) => {
    const ownerId = await getAuthUserId(ctx);
    const file = await ctx.db.get("audioFiles", id);
    if (!ownerId || !file || file.ownerId !== ownerId || !file.objectKey.startsWith("samples/")) {
      throw new ConvexError("Sample not found or access denied");
    }
    // Component deletion queues retryable R2 cleanup in this transaction.
    await r2.deleteObject(ctx, file.objectKey);
    await r2.deleteObject(ctx, `${file.objectKey}.waveform.json`);
    await syncEmbedding(ctx, id, null);
    if (file.analysisId) await ctx.db.delete("analysis", file.analysisId);
    await ctx.db.delete("audioFiles", id);
    // A pending signed PUT may finish after deletion. Sweep again once its
    // 15-minute URL has expired; completion cannot publish a deleted record.
    if (file.status !== "ready") await ctx.scheduler.runAfter(20 * 60 * 1000, internal.library.cleanupUpload, { key: file.objectKey });
    return null;
  },
});

export const cleanupUpload = internalMutation({
  args: { key: v.string() },
  handler: async (ctx, { key }) => {
    const file = await ctx.db.query("audioFiles").withIndex("by_objectKey", q => q.eq("objectKey", key)).unique();
    if (!key.startsWith("samples/") || file?.status === "ready") return;
    if (file?.analysisMode === "callback" && file.status !== "reserved") return;
    await r2.deleteObject(ctx, key);
    await r2.deleteObject(ctx, `${key}.waveform.json`);
    if (file) await ctx.db.patch("audioFiles", file._id, { status: "failed", visibility: "private", error: "Upload did not complete. Please try again." });
  },
});

/** Server/importer-only: browser clients must never receive this secret. */
export const fmaImportFields = { secret: v.string(), objectKey: v.string(), filename: v.string(), name: v.string(), artist: v.string(), license: v.string(), sourceUrl: v.string(), analysis: analysisPayload, waveform: v.array(v.number()) };
export const importSample = mutation({
  args: fmaImportFields,
  handler: async (ctx, { secret, analysis, waveform, ...metadata }) => {
    requireIngest(secret);
    if (!/^fma_small\/\d{3}\/\d{6}\.mp3$/.test(metadata.objectKey)) throw new ConvexError("Invalid FMA object key");
    validateAnalysis(analysis, waveform);
    const existing = await ctx.db.query("audioFiles").withIndex("by_objectKey", q => q.eq("objectKey", metadata.objectKey)).unique();
    if (existing?.analysisMode === "callback" && !["ready", "failed"].includes(existing.status || "")) throw new ConvexError("Callback analysis is in progress for this file");
    // Re-running the original feature-only import must not erase a later
    // embedding backfill for the same immutable, checksum-verified FMA object.
    const previous = existing?.analysisId ? await ctx.db.get("analysis", existing.analysisId) : null;
    const embedding = analysis.embedding ?? previous?.embedding ?? null;
    const melody = analysis.melody ?? previous?.melody ?? null;
    const id = existing?._id ?? await ctx.db.insert("audioFiles", { ...metadata, collection: "FMA Small", category: "Tracks", status: "reserved", visibility: "private" });
    const analysisId = existing?.analysisId ?? await ctx.db.insert("analysis", { ...analysis, embedding, melody, assetId: id });
    if (existing?.analysisId) await ctx.db.replace("analysis", analysisId, { ...analysis, embedding, melody, assetId: id });
    await ctx.db.patch("audioFiles", id, { ...metadata, collection: "FMA Small", category: "Tracks", analysisId, waveform, status: "ready", visibility: "public" });
    await syncEmbedding(ctx, id, embedding);
    return id;
  },
});
