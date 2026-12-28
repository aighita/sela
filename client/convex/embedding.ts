import { ConvexError, v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";

export const embeddingValidator = v.object({
  model: v.string(), modelVersion: v.string(), dimensions: v.number(),
  normalized: v.boolean(), pooling: v.string(), vector: v.array(v.float64()),
});
export type AudioEmbedding = typeof embeddingValidator.type;

export function validateEmbedding(value: AudioEmbedding) {
  if (!value.model || value.model.length > 256 || !value.modelVersion || value.modelVersion.length > 128 ||
      !value.pooling || value.pooling.length > 128 || value.dimensions !== 512 ||
      value.vector.length !== 512 || !value.normalized || value.vector.some(x => !Number.isFinite(x)) ||
      Math.abs(value.vector.reduce((sum, x) => sum + x * x, 0) - 1) > 1e-4) {
    throw new ConvexError("Expected a normalized 512-dimensional audio embedding");
  }
  return JSON.stringify([value.model, value.modelVersion, value.dimensions, value.pooling]);
}

/** Call in the same transaction as publishing, replacing or deleting analysis. */
export async function syncEmbedding(ctx: MutationCtx, assetId: Id<"audioFiles">, embedding: AudioEmbedding | null) {
  const existing = await ctx.db.query("audioEmbeddings").withIndex("by_assetId", q => q.eq("assetId", assetId)).unique();
  if (!embedding) {
    if (existing) await ctx.db.delete("audioEmbeddings", existing._id);
    return;
  }
  const namespace = validateEmbedding(embedding);
  const fields = { assetId, namespace, vector: embedding.vector };
  if (existing) await ctx.db.replace("audioEmbeddings", existing._id, fields);
  else await ctx.db.insert("audioEmbeddings", fields);
}
