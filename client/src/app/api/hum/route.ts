import { convexAuthNextjsToken } from "@convex-dev/auth/nextjs/server";
import { fetchAction, fetchMutation } from "convex/nextjs";
import { api } from "../../../../convex/_generated/api";
import { analyzeObject, workerHealth } from "@/lib/analyzer-server";

export const maxDuration = 300;
const MAX_BYTES = 4 * 1024 * 1024;
const failure = (error: string, status: number) => Response.json({ error }, { status });

async function readRecording(request: Request) {
  if (!request.body) throw new Error("Missing recording");
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.length;
      if (length > MAX_BYTES) { await reader.cancel(); throw new Error("Recording is too large"); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  const text = (start: number, count: number) => new TextDecoder().decode(bytes.subarray(start, start + count));
  if (length < 44 || text(0, 4) !== "RIFF" || text(8, 4) !== "WAVE" || text(12, 4) !== "fmt " || text(36, 4) !== "data") throw new Error("Expected a PCM WAV recording");
  const view = new DataView(bytes.buffer);
  const rate = view.getUint32(24, true);
  if (view.getUint32(16, true) !== 16 || view.getUint16(20, true) !== 1 || view.getUint16(22, true) !== 1 || view.getUint16(34, true) !== 16 ||
      rate < 8000 || rate > 96000 || view.getUint32(28, true) !== rate * 2 || view.getUint16(32, true) !== 2 ||
      view.getUint32(4, true) !== length - 8 || view.getUint32(40, true) !== length - 44 || (length - 44) % 2) throw new Error("Invalid WAV recording");
  const duration = (length - 44) / (rate * 2);
  if (duration < 0.5 || duration > 30.1) throw new Error("Record between half a second and 30 seconds");
  let energy = 0;
  for (let i = 44; i < length; i += 2) energy += (view.getInt16(i, true) / 32768) ** 2;
  if (Math.sqrt(energy / ((length - 44) / 2)) < 0.001) throw new Error("The recording is silent. Hum or play a sound closer to the microphone");
  return new Blob([bytes], { type: "audio/wav" });
}

export async function POST(request: Request) {
  // Cookie-authenticated uploads accept only same-origin browser requests.
  if (request.headers.get("origin") !== new URL(request.url).origin) return failure("Invalid request origin", 403);
  if (request.headers.get("content-type")?.split(";")[0] !== "audio/wav") return failure("Expected audio/wav", 415);
  if (Number(request.headers.get("content-length")) > MAX_BYTES) return failure("Recording is too large", 413);
  const token = await convexAuthNextjsToken();
  if (!token) return failure("Sign in before recording a sound", 401);
  const mode = new URL(request.url).searchParams.get("mode") === "audio" ? "audio" : "melody";
  try { await workerHealth(mode === "melody" ? "melody" : "embeddings"); } catch { return failure("The analyzer is offline or this search engine is not ready", 503); }
  let recording: Blob;
  try { recording = await readRecording(request); }
  catch (error) { return failure(error instanceof Error ? error.message : "Invalid recording", 422); }
  let key: string | undefined;
  let cleanupPending = false;
  let handedOff = false;
  let response: Response;
  try {
    const options = { token };
    const upload = await fetchMutation(api.r2.reserveHumRecording, {}, options);
    key = upload.key;
    const uploaded = await fetch(upload.url, { method: "PUT", body: recording, headers: { "Content-Type": "audio/wav" }, signal: AbortSignal.timeout(20000) });
    if (!uploaded.ok) throw new Error("Recording upload failed");
    if (mode === "melody") {
      const jobId = await fetchMutation(api.melodyJobs.start, { objectKey: key }, options);
      handedOff = true;
      response = Response.json({ method: "melody", jobId }, { status: 202 });
    } else {
      const { analysis, duration } = await analyzeObject(key, "hum.wav");
      if (!analysis.embedding) throw new Error("Audio embedding is unavailable");
      const { matches } = await fetchAction(api.search.similar, { query: { embedding: analysis.embedding }, limit: 12 }, options);
      response = Response.json({ method: "embedding", analysis, duration, matches, library: "real", cleanupPending: false });
    }
  } catch (error) {
    response = failure(error instanceof Error ? error.message : "Could not process this recording. Check the worker and R2 permissions", 502);
  } finally {
    if (key && !handedOff) {
      try { await fetchMutation(api.r2.releaseHumRecording, { key }, { token }); }
      catch { cleanupPending = true; console.warn("Hum recording cleanup deferred to the scheduled backup"); }
    }
  }
  if (cleanupPending && response.ok) {
    const result = await response.json();
    return Response.json({ ...result, cleanupPending: true });
  }
  return response;
}
