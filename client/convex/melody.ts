import { ConvexError, v } from "convex/values";
import type { Infer } from "convex/values";
import type { MutationCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";

export const MELODY_VERSION = "pyin-query-harmonic-cqt-dtw-v1";
export const melodyValidator = v.object({
  version: v.literal(MELODY_VERSION), stepSeconds: v.literal(0.25), frames: v.array(v.array(v.number())),
});
export type Melody = Infer<typeof melodyValidator>;

export function validateMelody(melody: Melody) {
  if (melody.frames.length > 2400 || melody.frames.some(row => row.length !== 12 || row.some(x => !Number.isInteger(x) || x < 0 || x > 255))) {
    throw new ConvexError("Invalid melody sequence");
  }
}

export async function syncMelody(ctx: MutationCtx, assetId: Id<"audioFiles">, melody: Melody | null | undefined) {
  const previous = await ctx.db.query("audioMelodies").withIndex("by_assetId", q => q.eq("assetId", assetId)).unique();
  if (!melody) {
    if (previous) await ctx.db.delete("audioMelodies", previous._id);
    return;
  }
  validateMelody(melody);
  // An empty sequence is a successful extraction of unpitched audio, not a missing backfill.
  const row = { assetId, version: melody.version, melody };
  if (previous) await ctx.db.replace("audioMelodies", previous._id, row);
  else await ctx.db.insert("audioMelodies", row);
}
