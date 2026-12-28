import { Workpool } from "@convex-dev/workpool";
import { components } from "./_generated/api";

// Matching requests share a single pool across users. Ingestion has its own
// coordinator; a busy Python worker returns 503 and Workpool backs off.
export const melodyPool = new Workpool(components.melodyWorkpool, {
  maxParallelism: 1,
  retryActionsByDefault: true,
  defaultRetryBehavior: { maxAttempts: 6, initialBackoffMs: 2000, base: 2 },
});
