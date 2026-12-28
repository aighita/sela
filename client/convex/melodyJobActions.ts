import { NonRetryableError } from "@convex-dev/workpool";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction, env } from "./_generated/server";
import { MELODY_VERSION, type Melody, validateMelody } from "./melody";
import type { Id } from "./_generated/dataModel";

async function worker(path: string, body: unknown): Promise<unknown> {
  if (!env.ANALYSIS_WORKER_URL || !env.WORKER_API_KEY) throw new NonRetryableError("Worker is not configured");
  const origin = new URL(env.ANALYSIS_WORKER_URL);
  if (origin.protocol !== "https:") throw new NonRetryableError("Worker must have a public HTTPS URL");
  const response = await fetch(`${origin.origin}${path}`, { method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${env.WORKER_API_KEY}` },
    body: JSON.stringify(body), signal: AbortSignal.timeout(120_000),
  });
  if (!response.ok) {
    if (response.status === 422) throw new NonRetryableError("No clear melody or incompatible melody input");
    if (response.status >= 400 && response.status < 500 && response.status !== 429) throw new NonRetryableError("Worker configuration rejected the request");
    throw new Error(`Worker temporarily unavailable (${response.status})`);
  }
  return response.json();
}

const record = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object";
type Hit = { id: Id<"audioFiles">; distance: number; startSeconds: number; endSeconds: number; transposeSemitones: number };

export const step = internalAction({
  args: { jobId: v.id("melodySearches"), step: v.number() },
  handler: async (ctx, args): Promise<null> => {
    const job = await ctx.runQuery(internal.melodyJobs.current, args);
    if (!job) return null;
    if (Date.now() >= job.expiresAt) { await ctx.runMutation(internal.melodyJobs.expire, { jobId: job._id }); return null; }
    if (!job.melody) {
      await ctx.runMutation(internal.melodyJobs.analyzing, { jobId: job._id });
      const result = await worker("/melody/analyze", { objectKey: job.objectKey, filename: "hum.wav", query: true });
      if (!record(result) || !record(result.melody) || result.melody.version !== MELODY_VERSION || result.melody.stepSeconds !== .25 || !Array.isArray(result.melody.frames) || typeof result.duration !== "number") throw new NonRetryableError("Invalid melody analysis response");
      const melody = result.melody as unknown as Melody;
      try { validateMelody(melody); } catch { throw new NonRetryableError("Invalid melody frames"); }
      if (melody.frames.length < 8 || melody.frames.length > 121 || !Number.isFinite(result.duration) || result.duration <= 0 || result.duration > 30.1) throw new NonRetryableError("Invalid query duration");
      await ctx.runMutation(internal.melodyJobs.checkpoint, { ...args, result: { kind: "analysis", melody, duration: result.duration } });
    } else {
      const batch = await ctx.runQuery(internal.melodyJobs.page, { cursor: job.cursor });
      let hits: Hit[] = [];
      if (batch.page.length) {
        const result = await worker("/melody/match", { query: job.melody, candidates: batch.page });
        if (!record(result) || !Array.isArray(result.matches) || result.matches.length > batch.page.length) throw new NonRetryableError("Invalid match response");
        const ids = new Set<string>(batch.page.map(row => row.id));
        const seen = new Set<string>();
        hits = result.matches.map((hit: unknown) => {
          if (!record(hit) || typeof hit.id !== "string" || !ids.has(hit.id) || seen.has(hit.id) ||
              ![hit.distance, hit.startSeconds, hit.endSeconds, hit.transposeSemitones].every(x => typeof x === "number" && Number.isFinite(x))) throw new NonRetryableError("Invalid melody match");
          const valid = hit as unknown as Hit;
          if (valid.distance < 0 || valid.distance > 1.001 || valid.startSeconds < 0 || valid.endSeconds <= valid.startSeconds || !Number.isInteger(valid.transposeSemitones) || Math.abs(valid.transposeSemitones) > 6) throw new NonRetryableError("Invalid melody alignment");
          seen.add(valid.id);
          return { id: valid.id, distance: valid.distance, startSeconds: valid.startSeconds, endSeconds: valid.endSeconds, transposeSemitones: valid.transposeSemitones };
        });
      }
      await ctx.runMutation(internal.melodyJobs.checkpoint, { ...args, result: {
        kind: "batch", hits, searched: batch.page.length, cursor: batch.isDone ? null : batch.continueCursor,
      } });
    }
    return null;
  },
});
