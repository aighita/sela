import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { parseEnv, parseArgs } from "node:util";

const client = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const root = resolve(client, "..");
const { values } = parseArgs({ options: { count: { type: "string", default: "800" }, manifest: { type: "string", default: "data/fma-next-800.json" }, "dry-run": { type: "boolean" }, wait: { type: "boolean" }, resume: { type: "boolean" } } });
const count = Number(values.count);
if (!Number.isInteger(count) || count < 1 || count > 8000) throw new Error("--count must be between 1 and 8000");
const config = { ...parseEnv(readFileSync(resolve(client, ".env.local"), "utf8")), ...process.env };
const secret = config.ANALYSIS_INGEST_SECRET;
if (!secret || !config.NEXT_PUBLIC_CONVEX_URL) throw new Error("Run library:configure-analysis first");
const call = async (path, args, kind = "query") => {
  const response = await fetch(`${config.NEXT_PUBLIC_CONVEX_URL}/api/${kind}`, { method: "POST", signal: AbortSignal.timeout(90000), headers: { "Content-Type": "application/json" }, body: JSON.stringify({ path, args: { secret, ...args }, format: "json" }) });
  const result = await response.json();
  if (!response.ok || result.status !== "success") throw new Error(`${path} failed: ${String(result.errorMessage || response.status).replaceAll(secret, "[redacted]")}`);
  return result.value;
};
const statuses = async keys => {
  const files = [];
  let control;
  for (let offset = 0; offset < keys.length || offset === 0; offset += 50) {
    control = await call("analysisPipeline:status", { keys: keys.slice(offset, offset + 50) });
    files.push(...control.files);
  }
  return { ...control, files, filesByKey: new Map(files.map(file => [file.key, file])) };
};
const sourceRoot = resolve(root, "data/fma_small");
const hash = bytes => createHash("sha256").update(bytes).digest("hex");
const sources = readdirSync(sourceRoot, { recursive: true }).filter(path => /^\d{3}\/\d{6}\.mp3$/.test(path)).sort();
const metadataResult = spawnSync("python3", ["-c", `
import csv,json,sys
fields=['track_title','artist_name','license_title','track_url']
ids=set(json.loads(sys.argv[2]))
with open(sys.argv[1],newline='',encoding='utf-8') as source:
    print(json.dumps({row['track_id']:{field:row[field].strip() for field in fields} for row in csv.DictReader(source) if row['track_id'] in ids}))
`, resolve(root, "data/fma_metadata/raw_tracks.csv"), JSON.stringify(sources.map(source => String(Number(source.split("/").pop().split(".")[0]))))], { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
if (metadataResult.status !== 0) throw new Error("Could not parse FMA attribution metadata");
const metadata = JSON.parse(metadataResult.stdout);
const eligible = sources.filter(source => {
  const track = metadata[String(Number(source.split("/").pop().split(".")[0]))];
  return track?.track_title && track.artist_name && track.license_title && /^https?:\/\//.test(track.track_url);
});
console.log(`${sources.length} source MP3s; ${eligible.length} have complete attribution/licenses. No local pre-analysis is required.`);
// A dry run can be used to validate the local dataset even when Convex is offline.
if (values["dry-run"]) {
  console.log(`Dry run: up to ${count} NEW tracks will be selected after checking Convex. No writes or network requests were made.`);
  process.exit(0);
}
await call("ingestionActions:preflight", {}, "action");
const manifestPath = resolve(root, values.manifest);
let plan;
if (existsSync(manifestPath)) {
  plan = JSON.parse(readFileSync(manifestPath, "utf8"));
  if (plan.version !== 1 || plan.deployment !== config.NEXT_PUBLIC_CONVEX_URL || plan.files.length !== count) throw new Error("Existing manifest belongs to a different deployment/count. Use --manifest with a different path for a NEW batch.");
  console.log(`Resuming the same ${count}-track batch from ${values.manifest}`);
} else {
  const known = await statuses(eligible.map(source => `fma_small/${source}`));
  const selected = eligible.filter(source => known.filesByKey.get(`fma_small/${source}`)?.status === "missing").slice(0, count);
  if (selected.length !== count) throw new Error(`Only ${selected.length} additional licensed tracks are available`);
  plan = { version: 1, deployment: config.NEXT_PUBLIC_CONVEX_URL, files: selected.map(source => {
    const bytes = readFileSync(resolve(sourceRoot, source));
    if (!bytes.length || bytes.length > 25 * 1024 * 1024) throw new Error(`Invalid audio size: ${source}`);
    const track = metadata[String(Number(source.split("/").pop().split(".")[0]))];
    return { objectKey: `fma_small/${source}`, filename: source.split("/").pop(), name: track.track_title, artist: track.artist_name, license: track.license_title, sourceUrl: track.track_url.replace(/^http:/, "https:"), audioHash: hash(bytes), audioSize: bytes.length };
  }) };
  // Exclusive creation: restarting this command can never silently add ANOTHER 800.
  writeFileSync(manifestPath, JSON.stringify(plan, null, 2) + "\n", { flag: "wx" });
  console.log(`Recorded a fixed batch of ${count} new tracks in ${values.manifest}`);
}
if (values.resume) await call("analysisPipeline:resume", {}, "mutation");
const before = await statuses(plan.files.map(item => item.objectKey));
if (before.paused) throw new Error(`Ingestion paused: ${before.error}. Fix the worker, then rerun with --resume.`);
for (const [index, item] of plan.files.entries()) {
  const existing = before.filesByKey.get(item.objectKey);
  if (["ready", "uploaded", "analyzing"].includes(existing?.status)) {
    console.log(`[${index + 1}/${count}] Already ${existing.status}: ${item.filename}`);
    continue;
  }
  if (!/^fma_small\/\d{3}\/\d{6}\.mp3$/.test(item.objectKey)) throw new Error("Invalid manifest object key");
  const audio = readFileSync(resolve(sourceRoot, item.objectKey.slice("fma_small/".length)));
  if (audio.length !== item.audioSize || hash(audio) !== item.audioHash) throw new Error(`Local audio changed: ${item.filename}`);
  const upload = await call("ingestionActions:prepareFma", item, "action");
  if (upload.existing) continue;
  if (upload.url) {
    const response = await fetch(upload.url, { method: "PUT", body: audio, headers: { "Content-Type": "audio/mpeg", "If-None-Match": "*" }, signal: AbortSignal.timeout(90000) });
    if (!response.ok) throw new Error(`R2 upload failed (${response.status}) for ${item.filename}; rerun to resume`);
  }
  await call("ingestionActions:commitFma", { id: upload.id, objectKey: item.objectKey, audioHash: item.audioHash, audioSize: item.audioSize }, "action");
  console.log(`[${index + 1}/${count}] Uploaded via Convex/R2; trigger handles analysis: ${item.filename}`);
}
do {
  const progress = await statuses(plan.files.map(item => item.objectKey));
  const ready = progress.files.filter(file => file.status === "ready" && file.indexed).length;
  const failed = progress.files.filter(file => file.status === "failed");
  console.log(`Batch: ${ready}/${count} ready + embedded; ${failed.length} failed; ${progress.active ? "one active job" : "no active job"}.`);
  if (progress.paused) throw new Error(`Ingestion paused: ${progress.error}. Fix the worker, then rerun with --resume.`);
  if (ready === count) { console.log(`Verified ${count} additional public, embedded samples.`); break; }
  if (ready + failed.length === count) {
    for (const file of failed) console.error(`${file.key}: ${file.error}`);
    throw new Error("Some tracks failed. Fix/review them, then rerun the SAME manifest to retry.");
  }
  if (!values.wait) { console.log("Processing continues server-side. Rerun the same command with --wait to monitor completion."); break; }
  await new Promise(resolve => setTimeout(resolve, 10000));
} while (true);
