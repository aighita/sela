import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import { internalMutation, mutation } from "./_generated/server";
import { r2 } from "./r2";

export const reserve = mutation({
  args: { filename: v.string() },
  handler: async (ctx, { filename }) => {
    const ownerId = await getAuthUserId(ctx);
    if (!ownerId) throw new ConvexError("Sign in to search by audio");
    if (!filename || filename.length > 255 || /[\\/\x00-\x1f]/.test(filename)) throw new ConvexError("Invalid filename");
    const extension = filename.split(".").pop()?.toLowerCase();
    if (!extension || !["wav", "mp3", "flac", "aac", "m4a", "ogg", "opus"].includes(extension)) throw new ConvexError("Unsupported audio format");
    const key = `queries/samples/${crypto.randomUUID()}.${extension}`;
    const upload = await r2.generateUploadUrl(key);
    await ctx.db.insert("audioFiles", { objectKey: key, filename, ownerId, visibility: "private", status: "reserved" });
    // Outlives the PUT URL and survives a disconnected client/server restart.
    await ctx.scheduler.runAfter(20 * 60 * 1000, internal.sampleSearch.cleanup, { key });
    return upload;
  },
});

export const cleanup = internalMutation({
  args: { key: v.string() },
  handler: async (ctx, { key }) => {
    if (!/^queries\/samples\/[0-9a-f-]{36}\.(wav|mp3|flac|aac|m4a|ogg|opus)$/.test(key)) throw new ConvexError("Not a sample search upload");
    const file = await ctx.db.query("audioFiles").withIndex("by_objectKey", q => q.eq("objectKey", key)).unique();
    await r2.deleteObject(ctx, key);
    if (file) await ctx.db.delete("audioFiles", file._id);
  },
});

export const release = mutation({
  args: { key: v.string() },
  handler: async (ctx, { key }) => {
    const ownerId = await getAuthUserId(ctx);
    const file = await ctx.db.query("audioFiles").withIndex("by_objectKey", q => q.eq("objectKey", key)).unique();
    if (!ownerId || !file || file.ownerId !== ownerId) throw new ConvexError("Search upload not found or access denied");
    await ctx.runMutation(internal.sampleSearch.cleanup, { key });
  },
});
