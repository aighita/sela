import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { parseEnv } from "node:util";

const clientRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const root = resolve(clientRoot, "..");
const config = { ...parseEnv(readFileSync(resolve(clientRoot, ".env.local"), "utf8")), ...process.env };
const dryRun = process.argv.includes("--dry-run");
const verifyOnly = process.argv.includes("--verify-only");
const repairMetadata = process.argv.includes("--repair-metadata");
const skipMissingAttribution = process.argv.includes("--skip-missing-attribution");
const sourceRoot = resolve(root, "data/fma_small");
const analysisRoot = resolve(root, "data/fma_small_analyzed");
const summary = JSON.parse(readFileSync(resolve(analysisRoot, "summary.json"), "utf8"));
const files = summary.files.filter(file => file.status === "ready");

const metadataResult = spawnSync("python3", ["-c", `
import csv, json, sys
ids = set(json.loads(sys.argv[2]))
with open(sys.argv[1], newline='', encoding='utf-8') as source:
    print(json.dumps({row['track_id']: {key: row[key] for key in ['track_title', 'artist_name', 'license_title', 'track_url']} for row in csv.DictReader(source) if row['track_id'] in ids}))
`, resolve(root, "data/fma_metadata/raw_tracks.csv"), JSON.stringify(files.map(file => String(Number(file.source.split("/").pop().split(".")[0]))))], { encoding: "utf8", maxBuffer: 4 * 1024 * 1024 });
if (metadataResult.status !== 0) throw new Error("Could not read FMA metadata with python3");
const metadata = JSON.parse(metadataResult.stdout);
const attributionIssues = files.flatMap(file => {
  const trackId = String(Number(file.source.split("/").pop().split(".")[0]));
  const track = metadata[trackId];
  const missing = ["track_title", "artist_name", "license_title"].filter(field => !track?.[field]?.trim());
  if (!/^https?:\/\//.test(track?.track_url?.trim() || "")) missing.push("track_url");
  return missing.length ? [{ source: file.source, missing }] : [];
});
if (attributionIssues.length) {
  const details = attributionIssues.map(issue => `${issue.source}: missing ${issue.missing.join(", ")}`).join("\n");
  if (!skipMissingAttribution) throw new Error(`Missing attribution or license for ${attributionIssues.length}/${files.length} tracks:\n${details}\nNo remote writes were made. Restore verified metadata or rerun with --skip-missing-attribution to exclude these tracks. Licenses are never inferred.`);
  console.warn(`Skipping ${attributionIssues.length}/${files.length} tracks with incomplete attribution or licenses:\n${details}`);
}
const excluded = new Set(attributionIssues.map(issue => issue.source));
const eligibleFiles = files.filter(file => !excluded.has(file.source));
if (!eligibleFiles.length) throw new Error("No tracks with complete attribution and licenses are available to import.");
const inside = (directory, path) => { const full = resolve(directory, path); if (!full.startsWith(directory + sep)) throw new Error("Path outside dataset"); return full; };
const hash = bytes => createHash("sha256").update(bytes).digest("hex");

// Validate the entire import before making any external writes.
const prepared = eligibleFiles.map(file => {
  if (!/^\d{3}\/\d{6}\.mp3$/.test(file.source)) throw new Error("Unexpected source filename");
  const audio = readFileSync(inside(sourceRoot, file.source));
  const analysis = JSON.parse(readFileSync(inside(analysisRoot, file.output), "utf8"));
  if (hash(audio) !== analysis.assetId || analysis.assetId !== file.assetId) throw new Error(`Audio checksum mismatch: ${file.source}`);
  const waveform = JSON.parse(readFileSync(inside(analysisRoot, analysis.artifacts.waveform), "utf8"));
  if (!Array.isArray(waveform.peaks) || !waveform.peaks.length || waveform.peaks.length > 512 || waveform.peaks.some(point => !Number.isFinite(point) || point < 0)) throw new Error(`Invalid waveform: ${file.source}`);
  const trackId = String(Number(file.source.split("/").pop().split(".")[0]));
  const track = metadata[trackId];
  if (!track?.track_title || !track.artist_name || !track.license_title || !/^https?:\/\//.test(track.track_url)) throw new Error(`Missing attribution or license: ${file.source}`);
  const objectKey = `fma_small/${file.source}`;
  const waveformKey = `${objectKey}.waveform.json`;
  delete analysis.assetId;
  analysis.artifacts = { ...analysis.artifacts, waveform: waveformKey };
  const waveformBytes = Buffer.from(JSON.stringify(waveform));
  // Capture immutable byte counts before passing Buffers to the HTTP client.
  return { audio, audioSize: audio.byteLength, waveformBytes, waveformSize: waveformBytes.byteLength, waveformKey, payload: {
    objectKey, filename: file.source.split("/").pop(), name: track.track_title, artist: track.artist_name,
    license: track.license_title, sourceUrl: track.track_url.replace(/^http:/, "https:"), analysis, waveform: waveform.peaks,
  } };
});
console.log(`Validated ${prepared.length} analyzed tracks, original audio checksums, waveforms and artist licenses.`);
if (dryRun) {
  console.log("Dry run complete. No R2 objects or Convex documents were written.");
} else {
  for (const name of ["NEXT_PUBLIC_CONVEX_URL", "ANALYSIS_INGEST_SECRET"]) if (!config[name]) throw new Error(`Missing ${name}`);
  const convex = async (path, args, kind = "mutation") => {
    const response = await fetch(`${config.NEXT_PUBLIC_CONVEX_URL}/api/${kind}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ path, args, format: "json" }), signal: AbortSignal.timeout(kind === "action" ? 90000 : 30000) });
    const result = await response.json();
    if (!response.ok || result.status !== "success") throw new Error(`Convex ${path} failed: ${result.errorMessage || response.status}`);
    return result.value;
  };
  // Connectivity/schema preflight before the first R2 upload.
  const secret = config.ANALYSIS_INGEST_SECRET;
  await convex("fmaStatus:verify", { secret, keys: [] }, "query");
  const put = async (url, bytes, type) => {
    if (!url) return; // Convex verified an identical existing object.
    const response = await fetch(url, { method: "PUT", headers: { "Content-Type": type, "If-None-Match": "*" }, body: bytes, signal: AbortSignal.timeout(60000) });
    if (!response.ok) {
      // Never dump the XML body: it may contain the signed URL or canonical
      // request. Only report the short error code/message for diagnosis.
      const xml = await response.text();
      const code = xml.match(/<Code>([^<]*)<\/Code>/)?.[1] || "UnknownError";
      const message = (xml.match(/<Message>([^<]*)<\/Message>/)?.[1] || "No error message returned").replace(/https?:\/\/\S+/g, "[redacted URL]").slice(0, 350);
      const hint = code === "AccessDenied" ? " Check that the R2 token configured in Convex has Object Read & Write access to this bucket."
        : code === "SignatureDoesNotMatch" ? " Redeploy the updated Convex signing function and confirm the R2 endpoint/access-key pair in Convex."
        : code === "ExpiredRequest" || code === "RequestTimeTooSkewed" ? " Check your system clock and rerun to obtain fresh upload URLs."
        : "";
      throw new Error(`R2 upload failed (${response.status}, ${code}): ${message}${hint}`);
    }
  };
  for (const [index, item] of (verifyOnly && !repairMetadata ? [] : prepared).entries()) {
    const checksums = { audioHash: hash(item.audio), waveformHash: hash(item.waveformBytes) };
    if (repairMetadata) {
      await convex("fma:repairMetadata", { secret, objectKey: item.payload.objectKey, ...checksums }, "action");
      console.log(`[${index + 1}/${prepared.length}] Verified bytes and repaired metadata: ${item.payload.filename}`);
      continue;
    }
    const upload = await convex("fma:prepare", { secret, objectKey: item.payload.objectKey, ...checksums }, "action");
    await put(upload.audioUrl, item.audio, "audio/mpeg");
    await put(upload.waveformUrl, item.waveformBytes, "application/json");
    await convex("fma:finish", { ...item.payload, secret, ...checksums }, "action");
    console.log(`[${index + 1}/${prepared.length}] Imported via Convex ${item.payload.filename}: ${item.payload.name}`);
  }
  // The backend accepts at most 100 keys per query. Keep batches smaller to
  // bound analysis-document reads, regardless of the collection's total size.
  const results = [];
  const verificationBatchSize = 50;
  for (let offset = 0; offset < prepared.length; offset += verificationBatchSize) {
    const keys = prepared.slice(offset, offset + verificationBatchSize).map(item => item.payload.objectKey);
    const batch = await convex("fmaStatus:verify", { secret, keys }, "query");
    results.push(...batch);
    console.log(`Verification progress: ${Math.min(offset + verificationBatchSize, prepared.length)}/${prepared.length} tracks checked.`);
  }
  const byKey = new Map(results.map(result => [result.key, result]));
  const failures = [];
  for (const item of prepared) {
    const result = byKey.get(item.payload.objectKey);
    if (!result || !result.ready || result.audioSize !== item.audioSize || result.waveformSize !== item.waveformSize) {
      failures.push({ key: item.payload.objectKey, ready: result?.ready ?? false,
        audioMetadataPresent: result?.audioMetadataPresent ?? null, waveformMetadataPresent: result?.waveformMetadataPresent ?? null,
        audioBytes: { expected: item.audioSize, actual: result?.audioSize ?? null },
        waveformBytes: { expected: item.waveformSize, actual: result?.waveformSize ?? null } });
    }
  }
  if (failures.length) {
    console.error(JSON.stringify(failures, null, 2));
    throw new Error(`Final verification failed for ${failures.length}/${prepared.length} tracks. Existing imports were not rolled back. The details above identify missing metadata or byte-size differences.`);
  }
  console.log(`Verified ${results.length} public Convex analyses and ${results.length * 2} R2 audio/waveform objects managed by the Convex R2 component.`);
}
