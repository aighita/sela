import { MOCK_SAMPLES } from "@/lib/exploration";
import { synthesizeDemo } from "@/lib/demo-audio";

export async function GET(request: Request) {
  const id = new URL(request.url).searchParams.get("id");
  const sample = MOCK_SAMPLES.find(sample => sample.id === id);
  if (!sample) return Response.json({ error: "Demo sample not found" }, { status: 404 });
  const blob = synthesizeDemo(sample);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const headers = new Headers({ "Content-Type": "audio/wav", "Accept-Ranges": "bytes", "Cache-Control": "public, max-age=86400", "X-Content-Type-Options": "nosniff" });
  const range = request.headers.get("range");
  if (range) {
    const match = /^bytes=(\d+)-(\d*)$/.exec(range);
    if (!match) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${bytes.length}` } });
    const start = Number(match[1]);
    const end = match[2] ? Math.min(Number(match[2]), bytes.length - 1) : bytes.length - 1;
    if (start >= bytes.length || end < start) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${bytes.length}` } });
    headers.set("Content-Range", `bytes ${start}-${end}/${bytes.length}`);
    headers.set("Content-Length", String(end - start + 1));
    return new Response(bytes.slice(start, end + 1), { status: 206, headers });
  }
  headers.set("Content-Length", String(bytes.length));
  return new Response(bytes, { headers });
}
