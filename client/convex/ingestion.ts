import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError, v } from "convex/values";
import { internalQuery } from "./_generated/server";
import { internalMutation, mutation } from "./functions";
import { requireIngest } from "./analysisPipeline";

export const fmaUploadFields = {
  secret: v.string(), objectKey: v.string(), filename: v.string(), name: v.string(), artist: v.string(), license: v.string(), sourceUrl: v.string(),
  audioHash: v.string(), audioSize: v.number(),
};
export const reserveFma = mutation({
  args: fmaUploadFields,
  handler: async (ctx, { secret, audioHash, audioSize, ...metadata }) => {
    requireIngest(secret);
    if (!/^fma_small\/\d{3}\/\d{6}\.mp3$/.test(metadata.objectKey) || metadata.filename !== metadata.objectKey.split("/").pop() ||
        !/^[a-f0-9]{64}$/.test(audioHash) || !Number.isInteger(audioSize) || audioSize <= 0 || audioSize > 25 * 1024 * 1024 ||
        !metadata.name.trim() || !metadata.artist.trim() || !metadata.license.trim() || !/^https?:\/\//.test(metadata.sourceUrl) ||
        [metadata.name, metadata.artist, metadata.license, metadata.sourceUrl].some(value => value.length > 1000)) throw new ConvexError("Invalid FMA audio or attribution");
    const file = await ctx.db.query("audioFiles").withIndex("by_objectKey", q => q.eq("objectKey", metadata.objectKey)).unique();
    if (file) {
      if (file.sourceHash && file.sourceHash !== audioHash) throw new ConvexError("Existing audio checksum differs");
      if (["ready", "uploaded", "analyzing"].includes(file.status || "")) return { id: file._id, existing: true };
      await ctx.db.patch("audioFiles", file._id, { ...metadata, analysisMode: "callback", sourceHash: audioHash, status: "reserved", visibility: "private", error: undefined });
      return { id: file._id, existing: false };
    }
    const id = await ctx.db.insert("audioFiles", { ...metadata, collection: "FMA Small", category: "Tracks", analysisMode: "callback", sourceHash: audioHash, status: "reserved", visibility: "private" });
    return { id, existing: false };
  },
});
export const owned = internalQuery({
  args: { key: v.string() },
  handler: async (ctx, { key }) => {
    const user = await getAuthUserId(ctx);
    const file = await ctx.db.query("audioFiles").withIndex("by_objectKey", q => q.eq("objectKey", key)).unique();
    if (!user || !file || file.ownerId !== user || file.analysisMode !== "callback") throw new ConvexError("Sample not found or access denied");
    return file;
  },
});
export const uploaded = internalMutation({
  args: { id: v.id("audioFiles"), audioHash: v.string() },
  handler: async (ctx, { id, audioHash }) => {
    const file = await ctx.db.get("audioFiles", id);
    if (!file || file.analysisMode !== "callback" || !/^[a-f0-9]{64}$/.test(audioHash) || (file.sourceHash && file.sourceHash !== audioHash)) throw new ConvexError("Invalid upload");
    if (file.status === "reserved") await ctx.db.patch("audioFiles", id, { sourceHash: audioHash, status: "uploaded" });
    else if (!["uploaded", "analyzing", "ready"].includes(file.status || "")) throw new ConvexError("Upload cannot be submitted in this state");
    return id;
  },
});
