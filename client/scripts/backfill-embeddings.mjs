import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const config = { ...parseEnv(readFileSync(resolve(root, ".env.local"), "utf8")), ...process.env };
for (const name of ["NEXT_PUBLIC_CONVEX_URL", "ANALYSIS_INGEST_SECRET"]) if (!config[name]) throw new Error(`Missing ${name}`);
const worker = (config.ANALYSIS_WORKER_URL || "http://127.0.0.1:8000").replace(/\/$/, "");
const verifyOnly = process.argv.includes("--verify-only");
const dryRun = process.argv.includes("--dry-run");
const healthResponse = await fetch(`${worker}/health`, { signal: AbortSignal.timeout(10000) });
if (!healthResponse.ok) throw new Error("Worker is unavailable");
const health = await healthResponse.json();
if (health.status !== "ok" || health.embeddings?.ready !== true || health.embeddings.dimensions !== 512) throw new Error("Worker embeddings are not ready. Configure CLAP_CHECKPOINT and EMBEDDING_PROVIDER=clap, then rebuild/restart the worker.");
const namespace = JSON.stringify([health.embeddings.model, health.embeddings.modelVersion, 512, health.embeddings.pooling]);
const call = async (path, args, kind = "query") => {
  const response = await fetch(`${config.NEXT_PUBLIC_CONVEX_URL}/api/${kind}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(30000),
    body: JSON.stringify({ path, args: { secret: config.ANALYSIS_INGEST_SECRET, ...args }, format: "json" }),
  });
  const result = await response.json();
  if (!response.ok || result.status !== "success") throw new Error(`Convex ${path} failed (${response.status}). Check deployment and ingestion credentials.`);
  return result.value;
};
let cursor = null, processed = 0, skipped = 0, failed = 0;
do {
  const batch = await call("embeddingBackfill:list", { paginationOpts: { numItems: 25, cursor } });
  for (const item of batch.page) {
    if (item.namespace === namespace) { skipped++; continue; }
    if (verifyOnly || dryRun) { console.log(`Missing compatible index: ${item.key}`); failed++; continue; }
    try {
      if (!item.analysisId) throw new Error("Missing canonical analysis");
      const response = await fetch(`${worker}/analyze`, {
        method: "POST", signal: AbortSignal.timeout(240000),
        headers: { "Content-Type": "application/json", ...(config.WORKER_API_KEY ? { Authorization: `Bearer ${config.WORKER_API_KEY}` } : {}) },
        body: JSON.stringify({ objectKey: item.key, filename: item.filename }),
      });
      if (!response.ok) {
        const failure = await response.json().catch(() => null);
        // A broken embedding engine affects every file: stop rather than run
        // through the entire collection reporting identical opaque 503s.
        if (failure?.error?.code === "EMBEDDING_FAILED") throw new Error("EMBEDDING_FAILED: worker inference failed. Stop, check worker logs, rebuild/restart and resume the backfill.");
        throw new Error(`Worker analysis failed (${response.status})`);
      }
      const { analysis } = await response.json();
      const e = analysis?.embedding;
      if (!e || JSON.stringify([e.model, e.modelVersion, e.dimensions, e.pooling]) !== namespace) throw new Error("Missing embedding or worker model changed mid-run");
      await call("embeddingBackfill:save", { id: item.id, analysisId: item.analysisId, previousNamespace: item.previousNamespace, embedding: e }, "mutation");
      processed++;
      console.log(`[${processed}] Indexed ${item.key}`);
    } catch (error) {
      failed++; console.error(`${item.key}: ${error.message}`);
      if (error.message.startsWith("EMBEDDING_FAILED:")) throw error;
    }
  }
  cursor = batch.isDone ? null : batch.continueCursor;
} while (cursor);
console.log(`${processed} indexed; ${skipped} already compatible; ${failed} ${dryRun ? "would need indexing" : "missing/failed"}. No R2 audio was uploaded, overwritten or deleted.`);
if (failed && !dryRun) process.exitCode = 1;
