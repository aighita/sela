"use node";
import { PutObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { env, internalAction } from "./_generated/server";
import { r2 } from "./r2";
import { checkObject, syncVerifiedMetadata } from "./fma";
import { callbackResult } from "./analysisPipeline";

export const dispatch = internalAction({
  args: { jobId: v.id("analysisAttempts") },
  handler: async (ctx, { jobId }): Promise<null> => {
    const { job, active } = await ctx.runQuery(internal.analysisPipeline.current, { jobId });
    if (!active) return null;
    try {
      if (!env.ANALYSIS_WORKER_URL || !env.WORKER_API_KEY) throw new Error("Worker dispatch is not configured");
      const origin = new URL(env.ANALYSIS_WORKER_URL);
      if (origin.protocol !== "https:") throw new Error("Convex requires a publicly reachable HTTPS worker");
      const headers = { Authorization: `Bearer ${env.WORKER_API_KEY}`, "Content-Type": "application/json" };
      const status = await fetch(`${origin.origin}/jobs/${jobId}`, { headers, signal: AbortSignal.timeout(10000) });
      if (status.status === 404) {
        const waveformUrl = await getSignedUrl(r2.client, new PutObjectCommand({ Bucket: r2.config.bucket, Key: `${job.objectKey}.waveform.json`, ContentType: "application/json" }), { expiresIn: 3600 });
        const response = await fetch(`${origin.origin}/jobs`, { method: "POST", headers, signal: AbortSignal.timeout(15000), body: JSON.stringify({
          jobId, objectKey: job.objectKey, filename: job.filename, assetId: job.assetId, sourceHash: job.sourceHash,
          callbackUrl: `${env.CONVEX_SITE_URL}/analysis/callback`, callbackToken: job.token, waveformUrl,
        }) });
        if (!response.ok) console.warn(`Worker job submission returned ${response.status}; holding the active slot for reconciliation`);
      } else if (!status.ok) console.warn(`Worker job status returned ${status.status}; holding the active slot`);
    } catch {
      // Never release a timed-out dispatch: it may already be running remotely.
      console.warn("Worker unreachable/unconfigured; retaining the active slot and retrying");
    }
    return null;
  },
});

export const receive = internalAction({
  args: { jobId: v.id("analysisAttempts"), token: v.string(), result: callbackResult },
  handler: async (ctx, args): Promise<{ accepted: boolean; duplicate: boolean }> => {
    const { job, active } = await ctx.runQuery(internal.analysisPipeline.current, { jobId: args.jobId, token: args.token });
    if (active && args.result.status === "ready" && await ctx.runQuery(internal.ingestionLookup.file, { id: job.assetId })) {
      const key = `${job.objectKey}.waveform.json`;
      const size = await checkObject(key, args.result.waveformHash);
      if (size === null) {
        if (await ctx.runQuery(internal.ingestionLookup.file, { id: job.assetId })) throw new Error("Waveform artifact is missing");
      } else await syncVerifiedMetadata(ctx, key, size);
    }
    return ctx.runMutation(internal.analysisPipeline.complete, args);
  },
});
