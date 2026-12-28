"use node";
import { PutObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { ConvexError, v } from "convex/values";
import { api, internal } from "./_generated/api";
import { action, env } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { fmaUploadFields } from "./ingestion";
import { checkObject, syncVerifiedMetadata } from "./fma";
import { r2 } from "./r2";
import { requireIngest } from "./analysisPipeline";

export const preflight = action({
  args: { secret: v.string() },
  handler: async (_ctx, { secret }) => {
    requireIngest(secret);
    if (!env.ANALYSIS_WORKER_URL?.startsWith("https://") || !env.WORKER_API_KEY) throw new Error("Set ANALYSIS_WORKER_URL (public HTTPS) and WORKER_API_KEY on Convex");
    const response = await fetch(`${env.ANALYSIS_WORKER_URL.replace(/\/$/, "")}/health`, { signal: AbortSignal.timeout(15000) });
    const health = await response.json();
    if (!response.ok || !health.embeddings?.ready || !health.jobs?.enabled) throw new Error("Worker callback jobs and embeddings must be ready before ingestion");
    if (health.jobs.callbackUrl !== `${env.CONVEX_SITE_URL}/analysis/callback`) throw new Error("Worker callback URL points to a different Convex deployment");
    const auth = await fetch(`${env.ANALYSIS_WORKER_URL.replace(/\/$/, "")}/jobs/preflight-${crypto.randomUUID()}`, { headers: { Authorization: `Bearer ${env.WORKER_API_KEY}` }, signal: AbortSignal.timeout(15000) });
    if (auth.status !== 404) throw new Error("Worker job authentication failed");
    return { ready: true };
  },
});

export const prepareFma = action({
  args: fmaUploadFields,
  handler: async (ctx, args): Promise<{ id: Id<"audioFiles">; existing: boolean; url: string | null }> => {
    requireIngest(args.secret);
    const reserved = await ctx.runMutation(api.ingestion.reserveFma, args);
    if (reserved.existing) return { ...reserved, url: null };
    const size = await checkObject(args.objectKey, args.audioHash);
    if (size !== null && size !== args.audioSize) throw new ConvexError("Audio size differs");
    const url = size !== null ? null : await getSignedUrl(r2.client, new PutObjectCommand({ Bucket: r2.config.bucket, Key: args.objectKey, ContentType: "audio/mpeg", IfNoneMatch: "*" }), { expiresIn: 900, signableHeaders: new Set(["content-type", "if-none-match"]) });
    return { ...reserved, url };
  },
});
export const commitFma = action({
  args: { secret: v.string(), id: v.id("audioFiles"), objectKey: v.string(), audioHash: v.string(), audioSize: v.number() },
  handler: async (ctx, args): Promise<Id<"audioFiles">> => {
    requireIngest(args.secret);
    const records = await ctx.runQuery(internal.ingestionLookup.file, { id: args.id });
    if (!records || records.ownerId || records.objectKey !== args.objectKey || records.sourceHash !== args.audioHash) throw new ConvexError("Invalid FMA reservation");
    const size = await checkObject(args.objectKey, args.audioHash);
    if (size === null || size !== args.audioSize) throw new ConvexError("Upload size or checksum differs");
    await syncVerifiedMetadata(ctx, args.objectKey, size);
    return ctx.runMutation(internal.ingestion.uploaded, { id: args.id, audioHash: args.audioHash });
  },
});
export const commitUser = action({
  args: { key: v.string(), audioHash: v.string() },
  handler: async (ctx, { key, audioHash }): Promise<Id<"audioFiles">> => {
    const file = await ctx.runQuery(internal.ingestion.owned, { key });
    const size = await checkObject(key, audioHash);
    if (size === null) throw new ConvexError("Audio upload is missing");
    await syncVerifiedMetadata(ctx, key, size);
    return ctx.runMutation(internal.ingestion.uploaded, { id: file._id, audioHash });
  },
});
