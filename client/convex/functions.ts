import { Triggers } from "convex-helpers/server/triggers";
import { customCtx, customMutation } from "convex-helpers/server/customFunctions";
import { mutation as rawMutation, internalMutation as rawInternalMutation } from "./_generated/server";
import type { DataModel } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import { syncMelody } from "./melody";

const triggers = new Triggers<DataModel>();
triggers.register("analysis", async (ctx, change) => {
  await syncMelody(ctx, (change.newDoc ?? change.oldDoc)!.assetId, change.newDoc?.melody);
});
triggers.register("audioFiles", async (ctx, change) => {
  if (change.newDoc?.analysisMode === "callback" && change.newDoc.status === "uploaded" && change.oldDoc?.status !== "uploaded") {
    await ctx.scheduler.runAfter(0, internal.analysisPipeline.pump, {});
  }
});
triggers.register("analysisControl", async (ctx, change) => {
  if (change.newDoc && !change.newDoc.paused && !change.newDoc.activeId &&
      (change.oldDoc?.activeId || change.oldDoc?.paused)) {
    await ctx.scheduler.runAfter(0, internal.analysisPipeline.pump, {});
  }
});
export const mutation = customMutation(rawMutation, customCtx(triggers.wrapDB));
export const internalMutation = customMutation(rawInternalMutation, customCtx(triggers.wrapDB));
