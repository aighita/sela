import { convexAuthNextjsToken } from "@convex-dev/auth/nextjs/server";
import { fetchAction, fetchMutation } from "convex/nextjs";
import { api } from "../../../../convex/_generated/api";
import { readBoundedBody, workerHealth } from "@/lib/analyzer-server";

export const maxDuration = 180;
const MAX_BYTES = 25 * 1024 * 1024;
const fail = (error: string, status: number) => Response.json({ error }, { status });

export async function POST(request: Request) {
  if (request.headers.get("origin") !== new URL(request.url).origin) return fail("Invalid request origin", 403);
  const token = await convexAuthNextjsToken();
  if (!token) return fail("Sign in to upload a sample", 401);
  if (Number(request.headers.get("content-length")) > MAX_BYTES) return fail("Maximum file size is 25 MB", 413);
  let filename: string;
  let name: string;
  try { filename = decodeURIComponent(request.headers.get("x-filename") || ""); name = decodeURIComponent(request.headers.get("x-sample-name") || "") || filename.replace(/\.[^.]+$/, ""); }
  catch { return fail("Invalid filename", 400); }
  if (!filename || filename.length > 255 || /[\\/\x00-\x1f]/.test(filename) || !/\.(wav|mp3|flac|m4a|aac|ogg|opus)$/i.test(filename) || !name.trim() || name.length > 120) return fail("Choose a supported audio file and a name up to 120 characters", 422);
  if (request.headers.get("x-share-confirmed") !== "true") return fail("Confirm that you have the rights to share this audio in Explore", 422);
  try {
    const health = await workerHealth();
    if (!health.jobs.enabled) return fail("Worker callback jobs are not configured. Set ANALYSIS_CALLBACK_URL and restart the worker.", 503);
  } catch { return fail("The analyzer is offline. Please try again when it is available.", 503); }
  let bytes: Uint8Array<ArrayBuffer>;
  try { bytes = await readBoundedBody(request, MAX_BYTES); } catch (error) { return fail(error instanceof Error ? error.message : "Invalid file", 422); }
  let key: string | undefined;
  let committed = false;
  try {
    const options = { token };
    const upload = await fetchMutation(api.library.reserveUpload, { filename, name, category: "Samples" }, options);
    key = upload.key;
    const response = await fetch(upload.url, { method: "PUT", body: new Blob([bytes]), headers: { "Content-Type": "application/octet-stream" }, signal: AbortSignal.timeout(60000) });
    if (!response.ok) throw new Error("Could not upload the audio to R2");
    const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    const audioHash = Array.from(hash, byte => byte.toString(16).padStart(2, "0")).join("");
    const id = await fetchAction(api.ingestionActions.commitUser, { key, audioHash }, options);
    committed = true;
    return Response.json({ id, status: "uploaded" }, { status: 202 });
  } catch (error) {
    return fail(error instanceof Error ? error.message : "Upload or analysis failed", 502);
  } finally {
    if (key && !committed) {
      try { await fetchMutation(api.library.failUpload, { key }, { token }); }
      catch { console.warn("Sample cleanup deferred to the scheduled backup"); }
    }
  }
}
