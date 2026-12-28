import { ConvexError, v } from "convex/values";
import { env, query } from "./_generated/server";
import { r2 } from "./r2";

export const verify = query({
  args: { secret: v.string(), keys: v.array(v.string()) },
  handler: async (ctx, { secret, keys }) => {
    if (!env.ANALYSIS_INGEST_SECRET || secret !== env.ANALYSIS_INGEST_SECRET) throw new ConvexError("FMA import is not authorized");
    if (keys.length > 100 || keys.some(key => !/^fma_small\/\d{3}\/\d{6}\.mp3$/.test(key))) throw new ConvexError("Invalid FMA verification keys");
    return Promise.all(keys.map(async key => {
      const file = await ctx.db.query("audioFiles").withIndex("by_objectKey", q => q.eq("objectKey", key)).unique();
      const analysis = file?.analysisId ? await ctx.db.get("analysis", file.analysisId) : null;
      const [audio, waveform] = await Promise.all([r2.getMetadata(ctx, key), r2.getMetadata(ctx, `${key}.waveform.json`)]);
      return { key, ready: file?.status === "ready" && file.visibility === "public" && analysis?.assetId === file._id,
        audioMetadataPresent: audio !== null, waveformMetadataPresent: waveform !== null,
        audioSize: audio?.size ?? null, waveformSize: waveform?.size ?? null };
    }));
  },
});
