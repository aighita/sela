"use node";

import { createHash } from "node:crypto";
import { PutObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { ConvexError, v } from "convex/values";
import { api, components } from "./_generated/api";
import { action, env, type ActionCtx } from "./_generated/server";
import { fmaImportFields } from "./library";
import { r2 } from "./r2";
import type { Id } from "./_generated/dataModel";

function authorize(secret: string, key: string) {
  if (!env.ANALYSIS_INGEST_SECRET || secret !== env.ANALYSIS_INGEST_SECRET) throw new ConvexError("FMA import is not authorized");
  if (!/^fma_small\/\d{3}\/\d{6}\.mp3$/.test(key)) throw new ConvexError("Invalid FMA object key");
}

async function signUpload(key: string, contentType: string) {
  // Sign exactly the headers sent by the importer, including the no-overwrite
  // condition. Keep using the Convex component's configured R2 client.
  return getSignedUrl(r2.client, new PutObjectCommand({
    Bucket: r2.config.bucket, Key: key, ContentType: contentType, IfNoneMatch: "*",
  }), { expiresIn: 900, signableHeaders: new Set(["content-type", "if-none-match"]) });
}

export async function checkObject(key: string, expectedHash: string) {
  if (!/^[a-f0-9]{64}$/.test(expectedHash)) throw new ConvexError("Invalid file checksum");
  const url = await r2.getUrl(key, { expiresIn: 60 });
  const response = await fetch(url, { signal: AbortSignal.timeout(20000) });
  if (response.status === 404) { await response.body?.cancel(); return null; }
  if (!response.ok || !response.body) { await response.body?.cancel(); throw new ConvexError("Could not verify the R2 object"); }
  const reader = response.body.getReader();
  const hash = createHash("sha256");
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 25 * 1024 * 1024) { await reader.cancel(); throw new ConvexError("FMA object exceeds 25 MB"); }
      hash.update(value);
    }
  } finally { reader.releaseLock(); }
  if (hash.digest("hex") !== expectedHash) throw new ConvexError(`Refusing mismatched R2 content: ${key}`);
  return size;
}

export async function syncVerifiedMetadata(ctx: ActionCtx, key: string, size: number) {
  await r2.syncMetadata(ctx, key);
  const metadata = await r2.getMetadata(ctx, key);
  if (!metadata) throw new ConvexError(`R2 metadata was not persisted for ${key}`);
  // ContentLength is optional in the SDK HEAD result. The verified GET stream
  // gives an authoritative byte count even if HEAD omitted that field.
  if (metadata.size !== size) {
    await ctx.runMutation(components.r2.lib.upsertMetadata, {
      key, bucket: metadata.bucket, size, lastModified: metadata.lastModified, link: metadata.link,
      ...(metadata.contentType ? { contentType: metadata.contentType } : {}),
      ...(metadata.sha256 ? { sha256: metadata.sha256 } : {}),
    });
  }
  const persisted = await r2.getMetadata(ctx, key);
  if (persisted?.size !== size) throw new ConvexError(`R2 metadata size was not persisted for ${key}`);
}

/** The importer never needs R2 access keys: Convex issues URLs for this dataset. */
export const prepare = action({
  args: { secret: v.string(), objectKey: v.string(), audioHash: v.string(), waveformHash: v.string() },
  handler: async (_ctx, { secret, objectKey, audioHash, waveformHash }) => {
    authorize(secret, objectKey);
    const waveformKey = `${objectKey}.waveform.json`;
    const [audioExists, waveformExists] = await Promise.all([checkObject(objectKey, audioHash), checkObject(waveformKey, waveformHash)]);
    const [audioUpload, waveformUpload] = await Promise.all([
      audioExists !== null ? null : signUpload(objectKey, "audio/mpeg"),
      waveformExists !== null ? null : signUpload(waveformKey, "application/json"),
    ]);
    return { audioUrl: audioUpload, waveformUrl: waveformUpload };
  },
});

/** Verify actual bytes, sync component metadata, then atomically publish analysis. */
export const finish = action({
  args: { ...fmaImportFields, audioHash: v.string(), waveformHash: v.string() },
  handler: async (ctx, { audioHash, waveformHash, ...payload }): Promise<Id<"audioFiles">> => {
    authorize(payload.secret, payload.objectKey);
    const waveformKey = `${payload.objectKey}.waveform.json`;
    if (payload.analysis.artifacts.waveform !== waveformKey) throw new ConvexError("Unexpected waveform artifact key");
    const [audioExists, waveformExists] = await Promise.all([checkObject(payload.objectKey, audioHash), checkObject(waveformKey, waveformHash)]);
    if (audioExists === null || waveformExists === null) throw new ConvexError("Upload both the original audio and waveform before publishing");
    await syncVerifiedMetadata(ctx, payload.objectKey, audioExists);
    await syncVerifiedMetadata(ctx, waveformKey, waveformExists);
    return ctx.runMutation(api.library.importSample, payload);
  },
});

/** Repair component metadata only; never PUT, delete or republish any objects. */
export const repairMetadata = action({
  args: { secret: v.string(), objectKey: v.string(), audioHash: v.string(), waveformHash: v.string() },
  handler: async (ctx, { secret, objectKey, audioHash, waveformHash }) => {
    authorize(secret, objectKey);
    const waveformKey = `${objectKey}.waveform.json`;
    const [audioSize, waveformSize] = await Promise.all([checkObject(objectKey, audioHash), checkObject(waveformKey, waveformHash)]);
    if (audioSize === null || waveformSize === null) throw new ConvexError(`Missing R2 object for ${objectKey}; rerun the import to upload the missing file`);
    await syncVerifiedMetadata(ctx, objectKey, audioSize);
    await syncVerifiedMetadata(ctx, waveformKey, waveformSize);
    return { audioSize, waveformSize };
  },
});
