import { paginationOptsValidator } from "convex/server";
import { ConvexError, v } from "convex/values";
import { env, mutation, query } from "./_generated/server";
import { embeddingValidator, syncEmbedding, validateEmbedding } from "./embedding";
import { melodyValidator, validateMelody } from "./melody";
import { mutation as triggeredMutation } from "./functions";

function authorize(secret: string) {
  if (!env.ANALYSIS_INGEST_SECRET || secret !== env.ANALYSIS_INGEST_SECRET) throw new ConvexError("Embedding backfill is not authorized");
}

export const list = query({
  args: { secret: v.string(), paginationOpts: paginationOptsValidator },
  handler: async (ctx, args) => {
    authorize(args.secret);
    if (args.paginationOpts.numItems > 50) throw new ConvexError("Request at most 50 backfill records");
    const page = await ctx.db.query("audioFiles").withIndex("by_visibility_and_status", q => q.eq("visibility", "public").eq("status", "ready")).paginate(args.paginationOpts);
    return { ...page, page: await Promise.all(page.page.map(async file => {
      const analysis = file.analysisId ? await ctx.db.get("analysis", file.analysisId) : null;
      const index = await ctx.db.query("audioEmbeddings").withIndex("by_assetId", q => q.eq("assetId", file._id)).unique();
      return { id: file._id, key: file.objectKey, filename: file.filename, analysisId: file.analysisId ?? null,
        previousNamespace: analysis?.embedding ? validateEmbedding(analysis.embedding) : null,
        namespace: analysis?.embedding && index ? validateEmbedding(analysis.embedding) === index.namespace ? index.namespace : null : null };
    })) };
  },
});

export const save = mutation({
  args: { secret: v.string(), id: v.id("audioFiles"), analysisId: v.id("analysis"), previousNamespace: v.union(v.null(), v.string()), embedding: embeddingValidator },
  handler: async (ctx, args) => {
    authorize(args.secret);
    validateEmbedding(args.embedding);
    const file = await ctx.db.get("audioFiles", args.id);
    // Never resurrect a sample deleted/changed while the worker was running.
    if (!file || file.status !== "ready" || file.visibility !== "public" || file.analysisId !== args.analysisId) throw new ConvexError("Sample changed or was deleted during backfill");
    const analysis = await ctx.db.get("analysis", args.analysisId);
    if (!analysis || analysis.assetId !== args.id) throw new ConvexError("Analysis no longer belongs to this sample");
    if ((analysis.embedding ? validateEmbedding(analysis.embedding) : null) !== args.previousNamespace) throw new ConvexError("Embedding changed during backfill; rerun to refresh this sample");
    await ctx.db.patch("analysis", args.analysisId, { embedding: args.embedding });
    await syncEmbedding(ctx, args.id, args.embedding);
    return null;
  },
});

export const listMelodies = query({
  args: { secret: v.string(), paginationOpts: paginationOptsValidator },
  handler: async (ctx, args) => {
    authorize(args.secret);
    if (args.paginationOpts.numItems > 25) throw new ConvexError("Request at most 25 records");
    const batch = await ctx.db.query("audioFiles").withIndex("by_visibility_and_status", q => q.eq("visibility", "public").eq("status", "ready")).paginate(args.paginationOpts);
    return { ...batch, page: await Promise.all(batch.page.map(async file => {
      const index = await ctx.db.query("audioMelodies").withIndex("by_assetId", q => q.eq("assetId", file._id)).unique();
      return { id: file._id, key: file.objectKey, filename: file.filename, analysisId: file.analysisId ?? null, version: index?.version ?? null };
    })) };
  },
});

export const saveMelody = triggeredMutation({
  args: { secret: v.string(), id: v.id("audioFiles"), analysisId: v.id("analysis"), previousVersion: v.union(v.null(), v.string()), melody: melodyValidator },
  handler: async (ctx, args) => {
    authorize(args.secret);
    validateMelody(args.melody);
    const file = await ctx.db.get("audioFiles", args.id);
    if (file?.status !== "ready" || file.visibility !== "public" || file.analysisId !== args.analysisId) throw new ConvexError("Sample changed during melody backfill");
    const analysis = await ctx.db.get("analysis", args.analysisId);
    const index = await ctx.db.query("audioMelodies").withIndex("by_assetId", q => q.eq("assetId", args.id)).unique();
    if (!analysis || analysis.assetId !== args.id || (index?.version ?? null) !== args.previousVersion) throw new ConvexError("Melody changed during backfill; rerun");
    // The analysis trigger updates the index in this same transaction.
    await ctx.db.patch("analysis", args.analysisId, { melody: args.melody });
    return null;
  },
});
