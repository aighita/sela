import "server-only";
import type { FunctionArgs } from "convex/server";
import type { api } from "../../convex/_generated/api";
import { parseWorkerAnalysis } from "./hum";

export const workerUrl = () => (process.env.ANALYSIS_WORKER_URL || "http://127.0.0.1:8000").replace(/\/$/, "");

export async function workerHealth(capability: "embeddings" | "melody" = "embeddings") {
  const response = await fetch(`${workerUrl()}/health`, { cache: "no-store", signal: AbortSignal.timeout(4000) });
  if (!response.ok) throw new Error("Analyzer is unavailable");
  const health = await response.json();
  if (health.status !== "ok" || health[capability]?.ready !== true) throw new Error(`Analyzer ${capability} is not ready`);
  return { available: true, workerVersion: health.workerVersion, analysisVersion: health.analysisVersion, melody: health.melody ?? { ready: false }, embeddings: health.embeddings ?? { ready: false }, jobs: health.jobs ?? { enabled: false } };
}

export async function analyzeObject(objectKey: string, filename: string, assetId?: string) {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (process.env.WORKER_API_KEY) headers.Authorization = `Bearer ${process.env.WORKER_API_KEY}`;
  const response = await fetch(`${workerUrl()}/analyze`, { method: "POST", headers,
    body: JSON.stringify({ objectKey, filename, ...(assetId ? { assetId } : {}) }), signal: AbortSignal.timeout(150000) });
  if (response.status === 503) {
    const failure = await response.json().catch(() => null);
    if (failure?.error?.code === "EMBEDDING_FAILED") throw new Error("The analyzer could not generate an audio embedding. No feature-only results were returned. Check the worker logs and retry.");
    throw new Error("The analyzer is busy. Please try again shortly.");
  }
  if (!response.ok) throw new Error(response.status === 503 ? "The analyzer is busy. Please try again shortly." : response.status === 422 ? "The analyzer could not decode this audio, or it exceeds the duration limit." : "The analyzer request failed. Check the worker and R2 configuration.");
  const body = await response.json();
  const parsed = parseWorkerAnalysis(body);
  if (!parsed.analysis.embedding) throw new Error("The worker did not generate an audio embedding. Configure EMBEDDING_PROVIDER=clap and CLAP_CHECKPOINT, then restart it.");
  if (!body.waveform || !Array.isArray(body.waveform.peaks) || body.waveform.peaks.length < 1 || body.waveform.peaks.length > 512 || body.waveform.peaks.some((value: unknown) => typeof value !== "number" || !Number.isFinite(value) || value < 0)) throw new Error("Invalid analyzer waveform");
  const canonical = { ...body.analysis };
  delete canonical.assetId;
  return { ...parsed, canonical: canonical as FunctionArgs<typeof api.library.completeUpload>["analysis"], waveform: body.waveform as { version: number; channels: number; points: number; peaks: number[] } };
}

export async function readBoundedBody(request: Request, maxBytes: number) {
  if (!request.body) throw new Error("Missing file");
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) { await reader.cancel(); throw new Error("File is too large (maximum 25 MB)"); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  if (!size) throw new Error("File is empty");
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  return bytes;
}
