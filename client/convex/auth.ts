import Google from "@auth/core/providers/google";
import { convexAuth, getAuthUserId } from "@convex-dev/auth/server";
import { env, query } from "./_generated/server";

export const { auth, signIn, signOut, store, isAuthenticated } = convexAuth({
  providers: [Google({ clientId: env.AUTH_GOOGLE_ID, clientSecret: env.AUTH_GOOGLE_SECRET })],
});

export const currentUser = query({
  args: {},
  handler: async (ctx) => {
    const id = await getAuthUserId(ctx);
    if (!id) return null;
    const user = await ctx.db.get("users", id);
    if (!user) return null;
    const profile = await ctx.db.query("profiles").withIndex("by_userId", q => q.eq("userId", id)).unique();
    const image = profile?.pictureId ? await ctx.storage.getUrl(profile.pictureId) : null;
    return { name: profile?.name ?? user.name ?? null, email: user.email ?? null, image: image ?? user.image ?? null };
  },
});
