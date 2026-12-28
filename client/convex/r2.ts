import { R2 } from "@convex-dev/r2";
import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError, v } from "convex/values";
import { components, internal } from "./_generated/api";
import type { DataModel } from "./_generated/dataModel";
import { env, mutation, internalMutation, query, type QueryCtx } from "./_generated/server";

export const r2 = new R2(components.r2, {
  bucket: env.R2_BUCKET,
  endpoint: env.R2_ENDPOINT,
  accessKeyId: env.R2_ACCESS_KEY_ID,
  secretAccessKey: env.R2_SECRET_ACCESS_KEY,
});

async function requireUserId(ctx: Pick<QueryCtx, "auth">) {
  // Convex Auth resolves a stable users ID across sessions. Do not derive an
  // owner by splitting the JWT subject or accepting a user ID from the client.
  const userId = await getAuthUserId(ctx);
  if (!userId) throw new ConvexError("Sign in to access audio files");
  return userId;
}

async function requireOwner(ctx: QueryCtx, key: string) {
  const userId = await requireUserId(ctx);
  const file = await ctx.db.query("audioFiles")
    .withIndex("by_objectKey", (q) => q.eq("objectKey", key))
    .unique();
  if (!file || file.ownerId !== userId) {
    throw new ConvexError("Audio file not found or access denied");
  }
  return file;
}

// Reserve ownership before giving out a signed PUT URL. Arbitrary client keys
// cannot be claimed later through syncMetadata.
export const generateUploadUrl = mutation({
  args: { filename: v.string() },
  returns: v.object({ key: v.string(), url: v.string() }),
  handler: async (ctx, { filename }) => {
    const userId = await requireUserId(ctx);
    if (!filename || filename.length > 255 || /[\\/\x00-\x1f]/.test(filename)) {
      throw new ConvexError("Invalid audio filename");
    }
    const extension = filename.split(".").pop()?.toLowerCase();
    if (!extension || !["wav", "flac", "mp3", "aac", "m4a", "ogg", "opus"].includes(extension)) {
      throw new ConvexError("Unsupported audio format");
    }
    const key = `originals/${crypto.randomUUID()}.${extension}`;
    const upload = await r2.generateUploadUrl(key);
    await ctx.db.insert("audioFiles", {
      objectKey: key, filename, ownerId: userId,
    });
    return upload;
  },
});

const client = r2.clientApi<DataModel>({
  checkUpload: async (ctx) => { await requireUserId(ctx); },
  onUpload: async (ctx, _bucket, key) => { await requireOwner(ctx, key); },
  checkReadKey: async (ctx, _bucket, key) => { await requireOwner(ctx, key); },
});

export const syncMetadata = client.syncMetadata;
export const getMetadata = client.getMetadata;

export const getDownloadUrl = query({
  args: { key: v.string() },
  returns: v.string(),
  handler: async (ctx, { key }) => {
    const file = await ctx.db.query("audioFiles").withIndex("by_objectKey", q => q.eq("objectKey", key)).unique();
    if (!file || file.visibility !== "public" || file.status !== "ready") await requireOwner(ctx, key);
    return r2.getUrl(key, { expiresIn: 900 });
  },
});

export const reserveHumRecording = mutation({
  args: {},
  returns: v.object({ key: v.string(), url: v.string() }),
  handler: async (ctx): Promise<{ key: string; url: string }> => {
    const ownerId = await requireUserId(ctx);
    const key = `queries/hum/${crypto.randomUUID()}.wav`;
    const upload = await r2.generateUploadUrl(key);
    await ctx.db.insert("audioFiles", { objectKey: key, filename: "hum.wav", ownerId });
    // Backup cleanup survives client disconnection and Next process termination.
    // Run after the signed upload URL's default 15-minute validity window.
    await ctx.scheduler.runAfter(20 * 60 * 1000, internal.r2.cleanupHumRecording, { key });
    return upload;
  },
});

export const cleanupHumRecording = internalMutation({
  args: { key: v.string() },
  handler: async (ctx, { key }) => {
    if (!/^queries\/hum\/[0-9a-f-]{36}\.wav$/.test(key)) throw new ConvexError("Not a query recording");
    const file = await ctx.db.query("audioFiles").withIndex("by_objectKey", q => q.eq("objectKey", key)).unique();
    // The backup also deletes a late PUT using a previously issued signed URL.
    await r2.deleteObject(ctx, key);
    if (file) await ctx.db.delete("audioFiles", file._id);
  },
});

export const releaseHumRecording = mutation({
  args: { key: v.string() },
  handler: async (ctx, { key }) => {
    await requireOwner(ctx, key);
    // A submission may commit even if Next.js loses the mutation response.
    // Do not delete an accepted job's recording during request cleanup.
    const job = await ctx.db.query("melodySearches").withIndex("by_objectKey", q => q.eq("objectKey", key)).unique();
    if (job && ["queued", "analyzing", "matching"].includes(job.status)) return;
    await ctx.runMutation(internal.r2.cleanupHumRecording, { key });
  },
});

export const humLibrary = query({
  args: {},
  handler: async (ctx) => {
    const userId = await requireUserId(ctx);
    // Bounded MVP candidate pool. Never return another user's private audio.
    const rows = await ctx.db.query("analysis").order("desc").take(256);
    const samples = [];
    const seen = new Set<string>();
    for (const row of rows) {
      if (seen.has(row.assetId)) continue;
      const file = await ctx.db.get("audioFiles", row.assetId);
      if (!file || file.ownerId !== userId || file.objectKey.startsWith("queries/hum/")) continue;
      seen.add(row.assetId);
      samples.push({ id: file._id, name: file.filename, duration: row.source.durationSeconds,
        audioUrl: `/api/sample-audio?key=${encodeURIComponent(file.objectKey)}`, previewKind: "original" as const,
        analysis: { analysisVersion: row.analysisVersion, rhythm: { bpm: row.rhythm.bpm, mapBpm: row.rhythm.mapBpm, onsetRate: row.rhythm.onsetRate },
          tonal: { pitchClass: row.tonal.pitchClass, mode: row.tonal.mode },
          dynamics: { integratedLufs: row.dynamics.integratedLufs, rmsMean: row.dynamics.rmsMean },
          spectral: { centroidMeanHz: row.spectral.centroidMeanHz }, embedding: null } });
    }
    return samples;
  },
});
