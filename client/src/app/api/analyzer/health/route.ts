import { connection } from "next/server";
import { workerHealth } from "@/lib/analyzer-server";

export async function GET(request: Request) {
  await connection();
  try { return Response.json(await workerHealth(new URL(request.url).searchParams.get("capability") === "melody" ? "melody" : "embeddings"), { headers: { "Cache-Control": "no-store" } }); }
  catch { return Response.json({ available: false }, { status: 503, headers: { "Cache-Control": "no-store" } }); }
}
