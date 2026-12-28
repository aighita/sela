import { appendFileSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";
import { spawnSync } from "node:child_process";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const config = { ...parseEnv(readFileSync(resolve(root, ".env.local"), "utf8")), ...process.env };
const worker = config.ANALYSIS_PUBLIC_WORKER_URL || config.ANALYSIS_WORKER_URL;
if (!worker || new URL(worker).protocol !== "https:") throw new Error("Set ANALYSIS_PUBLIC_WORKER_URL to the public HTTPS tunnel URL (not localhost); the Next.js worker URL can remain local");
if (!config.WORKER_API_KEY || !config.ANALYSIS_INGEST_SECRET) throw new Error("Configure WORKER_API_KEY and ANALYSIS_INGEST_SECRET first");
const cloud = new URL(config.NEXT_PUBLIC_CONVEX_URL);
if (cloud.protocol !== "https:" || !cloud.hostname.endsWith(".convex.cloud")) throw new Error("Set the Convex HTTP site URL manually for a self-hosted deployment");
cloud.hostname = cloud.hostname.replace(/\.convex\.cloud$/, ".convex.site");
const callbackUrl = `${cloud.origin}/analysis/callback`;
const workerEnvPath = resolve(root, "../worker/.env");
const workerConfig = parseEnv(readFileSync(workerEnvPath, "utf8"));
if (workerConfig.WORKER_API_KEY !== config.WORKER_API_KEY) throw new Error("WORKER_API_KEY differs between worker/.env and client/.env.local. Match them before configuring Convex.");
for (const [name, value] of Object.entries({ ANALYSIS_WORKER_URL: worker.replace(/\/$/, ""), WORKER_API_KEY: config.WORKER_API_KEY, ANALYSIS_INGEST_SECRET: config.ANALYSIS_INGEST_SECRET })) {
  const result = spawnSync("bun", ["--bun", "node_modules/convex/bin/main.js", "env", "set", name], { cwd: root, input: value, encoding: "utf8", timeout: 30000 });
  if (result.status !== 0) throw new Error(`Could not set ${name} on Convex. Check CLI authentication/network. Secret output suppressed.`);
  console.log(`Configured Convex ${name}`);
}
// Append only a non-secret setting, preserving every existing credential line.
if (workerConfig.ANALYSIS_CALLBACK_URL !== callbackUrl) appendFileSync(workerEnvPath, `\nANALYSIS_CALLBACK_URL=${callbackUrl}\n`);
console.log("Configured worker callback URL. Rebuild/restart the worker, then deploy Convex and run library:ingest.");
