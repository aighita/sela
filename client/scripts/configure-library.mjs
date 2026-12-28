import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";
import { spawnSync } from "node:child_process";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const config = { ...parseEnv(readFileSync(resolve(root, ".env.local"), "utf8")), ...process.env };
const secret = config.ANALYSIS_INGEST_SECRET;
if (!secret || secret.length < 32) throw new Error("Set a random server-only ANALYSIS_INGEST_SECRET in client/.env.local first");
const result = spawnSync("bun", ["--bun", "node_modules/convex/bin/main.js", "env", "set", "ANALYSIS_INGEST_SECRET"], {
  cwd: root, input: secret, encoding: "utf8", timeout: 25000,
});
const output = `${result.stdout || ""}${result.stderr || ""}`.replaceAll(secret, "[redacted]");
console.log(output);
if (result.status !== 0) throw new Error("Could not configure the Convex ingestion secret. Check network access and Convex CLI authentication.");
console.log("Convex and Next.js now share the server-only ingestion secret. Restart Next.js if it was already running.");
