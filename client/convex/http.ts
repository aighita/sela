import { httpRouter } from "convex/server";
import { auth } from "./auth";
import { httpAction } from "./_generated/server";
import { internal } from "./_generated/api";
import type { FunctionArgs } from "convex/server";

const http = httpRouter();
auth.addHttpRoutes(http);
http.route({ path: "/analysis/callback", method: "POST", handler: httpAction(async (ctx, request) => {
  const authorization = request.headers.get("authorization");
  if (!authorization?.startsWith("Bearer ")) return new Response("Unauthorized", { status: 401 });
  const reader = request.body?.getReader();
  if (!reader) return new Response("Missing body", { status: 400 });
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 2 * 1024 * 1024) { await reader.cancel(); return new Response("Body too large", { status: 413 }); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  try {
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
    const payload: unknown = JSON.parse(new TextDecoder().decode(bytes));
    if (!payload || typeof payload !== "object" || !("jobId" in payload) || typeof payload.jobId !== "string" || !("result" in payload)) return new Response("Invalid callback", { status: 400 });
    // The internal function's Convex validators validate the ID and full nested
    // result before execution; this cast does not bypass runtime validation.
    const args = { jobId: payload.jobId, token: authorization.slice(7), result: payload.result } as FunctionArgs<typeof internal.analysisDispatch.receive>;
    const result = await ctx.runAction(internal.analysisDispatch.receive, args);
    return Response.json(result);
  } catch { return new Response("Callback rejected or temporarily unavailable; retry", { status: 400 }); }
}) });
export default http;
