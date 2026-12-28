import { convexAuthNextjsToken } from "@convex-dev/auth/nextjs/server";
import { fetchAction, fetchMutation } from "convex/nextjs";
import { api } from "../../../../convex/_generated/api";
import { analyzeObject, readBoundedBody, workerHealth } from "@/lib/analyzer-server";

export const maxDuration = 240;
const MAX_BYTES = 25 * 1024 * 1024;
const fail = (error: string, status: number) => Response.json({ error }, { status });

export async function POST(request: Request) {
  if (request.headers.get("origin") !== new URL(request.url).origin) return fail("Invalid request origin", 403);
  const token = await convexAuthNextjsToken();
  if (!token) return fail("Sign in to search by audio", 401);
  if (Number(request.headers.get("content-length")) > MAX_BYTES) return fail("Maximum file size is 25 MB", 413);
  let filename: string;
  try { filename = decodeURIComponent(request.headers.get("x-filename") || ""); }
  catch { return fail("Invalid filename", 400); }
  if (!filename || filename.length > 255 || /[\\/\x00-\x1f]/.test(filename) || !/\.(wav|mp3|flac|m4a|aac|ogg|opus)$/i.test(filename)) return fail("Choose a supported audio file", 422);
  try { await workerHealth(); } catch { return fail("The analyzer is offline. Please try again when it is available.", 503); }
  let bytes: Uint8Array<ArrayBuffer>;
  try { bytes = await readBoundedBody(request, MAX_BYTES); }
  catch (error) { return fail(error instanceof Error ? error.message : "Invalid file", 422); }
  let key: string | undefined;
  let cleanupPending = false;
  let response: Response;
  try {
    const options = { token };
    const upload = await fetchMutation(api.sampleSearch.reserve, { filename }, options);
    key = upload.key;
    const uploaded = await fetch(upload.url, { method: "PUT", body: new Blob([bytes]), headers: { "Content-Type": "application/octet-stream" }, signal: AbortSignal.timeout(60000) });
    if (!uploaded.ok) throw new Error("Could not upload the search audio to R2");
    const { analysis, duration } = await analyzeObject(key, filename);
    if (!analysis.embedding) throw new Error("Audio embedding is unavailable");
    const { matches } = await fetchAction(api.search.similar, { query: { embedding: analysis.embedding }, limit: 60 }, options);
    // Analysis is returned only to the caller, never inserted into the library.
    response = Response.json({ method: "embedding", filename, analysis, duration, matches, library: "real", cleanupPending: false });
  } catch (error) {
    response = fail(error instanceof Error ? error.message : "Could not analyze the search audio", 502);
  } finally {
    if (key) {
      try { await fetchMutation(api.sampleSearch.release, { key }, { token }); }
      catch { cleanupPending = true; console.warn("Search audio cleanup deferred to the scheduled backup"); }
    }
  }
  if (response.ok && cleanupPending) return Response.json({ ...await response.json(), cleanupPending: true });
  return response;
}
