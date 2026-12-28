import { convexAuthNextjsToken } from "@convex-dev/auth/nextjs/server";
import { fetchQuery } from "convex/nextjs";
import { api } from "../../../../convex/_generated/api";

/** Same-origin streaming avoids exposing R2 credentials or requiring bucket CORS. */
export async function GET(request: Request) {
  const token = await convexAuthNextjsToken();
  const key = new URL(request.url).searchParams.get("key");
  if (!key || key.length > 1024) return Response.json({ error: "Invalid sample key" }, { status: 400 });
  const range = request.headers.get("range");
  if (range && !/^bytes=\d+-\d*$/.test(range)) return new Response(null, { status: 416 });
  let url: string;
  try { url = await fetchQuery(api.r2.getDownloadUrl, { key }, { token: token ?? undefined }); }
  catch { return Response.json({ error: "Sample not found or access denied" }, { status: 404 }); }
  try {
    const upstream = await fetch(url, { headers: range ? { Range: range } : {}, signal: request.signal, cache: "no-store" });
    if (![200, 206].includes(upstream.status)) { await upstream.body?.cancel(); return Response.json({ error: "Audio could not be loaded" }, { status: upstream.status === 416 ? 416 : 502 }); }
    const types: Record<string, string> = { wav: "audio/wav", flac: "audio/flac", mp3: "audio/mpeg", aac: "audio/aac", m4a: "audio/mp4", ogg: "audio/ogg", opus: "audio/ogg" };
    const contentType = types[key.split(".").pop()?.toLowerCase() ?? ""] ?? "application/octet-stream";
    const headers = new Headers({ "Content-Type": contentType, "Cache-Control": "private, no-store", "Accept-Ranges": "bytes", "X-Content-Type-Options": "nosniff" });
    const download = new URL(request.url).searchParams.get("download");
    if (download) {
      const filename = download.replace(/[\\/\x00-\x1f\x7f]/g, "_").slice(0, 180);
      const encoded = encodeURIComponent(filename).replace(/['()*]/g, char => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
      headers.set("Content-Disposition", `attachment; filename="sample.${key.split(".").pop()?.replace(/[^a-z0-9]/gi, "") || "audio"}"; filename*=UTF-8''${encoded}`);
    }
    for (const name of ["Content-Length", "Content-Range"]) { const value = upstream.headers.get(name); if (value) headers.set(name, value); }
    return new Response(upstream.body, { status: upstream.status, headers });
  } catch { return Response.json({ error: "Audio service is unavailable" }, { status: 502 }); }
}
