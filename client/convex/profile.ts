import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError, v } from "convex/values";
import { mutation } from "./_generated/server";

export const generateImageUploadUrl = mutation({
  args: {},
  handler: async ctx => {
    if (!await getAuthUserId(ctx)) throw new ConvexError("Sign in to edit your profile");
    return ctx.storage.generateUploadUrl();
  },
});

export const update = mutation({
  args: { name: v.string(), pictureId: v.optional(v.id("_storage")) },
  handler: async (ctx, { name: rawName, pictureId }) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new ConvexError("Sign in to edit your profile");
    const name = rawName.trim();
    if (!name || name.length > 80 || /[\x00-\x1f]/.test(name)) throw new ConvexError("Use a name between 1 and 80 characters");
    if (pictureId) {
      const image = await ctx.db.system.get("_storage", pictureId);
      if (!image || image.size > 2 * 1024 * 1024 || !["image/jpeg", "image/png", "image/webp"].includes(image.contentType || "")) throw new ConvexError("Use a JPG, PNG or WebP image up to 2 MB");
    }
    const existing = await ctx.db.query("profiles").withIndex("by_userId", q => q.eq("userId", userId)).unique();
    const fields = { name, ...(pictureId ? { pictureId } : {}) };
    if (existing) await ctx.db.patch("profiles", existing._id, fields);
    else await ctx.db.insert("profiles", { userId, ...fields });
  },
});
