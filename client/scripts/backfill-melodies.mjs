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
const version = "pyin-query-harmonic-cqt-dtw-v1";
if (!health.melody?.ready || health.melody.version !== version) throw new Error("Worker melody engine is not ready. Rebuild/restart the worker first.");
async function call(path, args, kind = "query") {
  const response = await fetch(`${config.NEXT_PUBLIC_CONVEX_URL}/api/${kind}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(30000),
    body: JSON.stringify({ path, args: { secret: config.ANALYSIS_INGEST_SECRET, ...args }, format: "json" }),
  });
  const result = await response.json();
  if (!response.ok || result.status !== "success") throw new Error(`Convex ${path} failed; check deployment and ingestion credentials`);
  return result.value;
}
let cursor = null, indexed = 0, skipped = 0, failed = 0;
do {
  const batch = await call("embeddingBackfill:listMelodies", { paginationOpts: { numItems: 25, cursor } });
  for (const item of batch.page) {
    if (item.version === version) { skipped++; continue; }
    if (verifyOnly || dryRun) { failed++; console.log(`Missing melody index: ${item.key}`); continue; }
    try {
      if (!item.analysisId) throw new Error("Missing canonical analysis");
      const response = await fetch(`${worker}/melody/analyze`, {
        method: "POST", signal: AbortSignal.timeout(240000),
        headers: { "Content-Type": "application/json", ...(config.WORKER_API_KEY ? { Authorization: `Bearer ${config.WORKER_API_KEY}` } : {}) },
        body: JSON.stringify({ objectKey: item.key, filename: item.filename, query: false }),
      });
      if (response.status === 503) throw new Error("WORKER_BUSY: let the ingestion finish, then rerun this resumable backfill");
      if (!response.ok) throw new Error(`Melody extraction failed (${response.status})`);
      const { melody } = await response.json();
      if (melody?.version !== version) throw new Error("Worker melody version changed; restart the backfill");
      await call("embeddingBackfill:saveMelody", { id: item.id, analysisId: item.analysisId, previousVersion: item.version, melody }, "mutation");
      console.log(`[${++indexed}] Indexed melody ${item.key} (${melody.frames.length} frames)`);
    } catch (error) {
      failed++; console.error(`${item.key}: ${error.message}`);
      if (error.message.startsWith("WORKER_BUSY:")) throw error;
    }
  }
  cursor = batch.isDone ? null : batch.continueCursor;
} while (cursor);
console.log(`${indexed} indexed; ${skipped} compatible; ${failed} ${dryRun ? "need indexing" : "missing/failed"}. No R2 audio or CLAP embeddings were modified.`);
if (failed && !dryRun) process.exitCode = 1;
