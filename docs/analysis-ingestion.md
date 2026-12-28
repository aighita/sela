# Trigger-driven audio ingestion

Audio is registered through Convex, stored in R2 using Convex-issued signed URLs,
and only published after the worker has returned a valid analysis and embedding.
There is no separate Convex queue/workpool component. Uploaded file states are the
backlog; one transactional control document owns the only active callback job.

```text
Convex reservation → signed R2 upload → verified upload commit
  → audioFiles trigger → claim one active job → worker POST /jobs (202)
  → download / analyze / embed / upload waveform
  → authenticated Convex webhook → publish + index + release active slot
  → control trigger → dispatch the next uploaded file
```

## Configure and run

The existing worker must have a public HTTPS endpoint reachable from Convex.
Next.js may continue to use localhost for its synchronous hum/search requests.
From the repository root:

```sh
cd client
ANALYSIS_PUBLIC_WORKER_URL=https://sela-worker.youlee.world bun run library:configure-analysis
bun --bun node_modules/convex/bin/main.js dev --once
cd ..
./worker/start.sh
cd client
bun run library:ingest --count 800 --wait
```

The configuration command checks that Next.js and the worker use the same API key,
sets `ANALYSIS_WORKER_URL`, `WORKER_API_KEY`, and `ANALYSIS_INGEST_SECRET` on Convex
without printing credentials, and appends the correct non-secret
`ANALYSIS_CALLBACK_URL` to `worker/.env`. Restarting the worker enables `/jobs`.
The callback URL is the deployment's **convex.site** URL with `/analysis/callback`,
not its convex.cloud RPC URL. No shared webhook secret is needed: each job has a
new random, private callback capability.

The importer preflights worker embedding readiness, callback URL and authentication.
It skips already registered FMA keys and metadata with missing attribution/license,
then records exactly 800 NEW tracks in `data/fma-next-800.json`. It uploads original
audio without requiring any local pre-analysis. The first successful upload commit
starts the state machine while later files are still uploading.

Re-running the same manifest resumes the same batch, never selects another 800,
and skips uploaded/analyzing/ready files. Use a different `--manifest` path to
explicitly create a later batch. `--dry-run` validates local eligibility without
network access or writes; it cannot determine which files already exist remotely.
`--wait` monitors until every planned file is public and vector-indexed. Without
it, the command returns after uploads and processing continues server-side.

## States and guarantees

- `reserved`: private row; upload is incomplete. No worker request is sent yet.
- `uploaded`: R2 bytes and SHA-256 have been verified; eligible for the trigger.
- `analyzing`: exactly one active attempt has claimed the singleton slot.
- `ready`: canonical analysis, waveform peaks and embedding index committed together;
  visible in Explore. The waveform artifact is also verified and registered in R2.
- `failed`: private; error retained. Invalid media allows the next file to start.
  An embedding/engine/storage failure pauses the controller to avoid failing the whole batch.

The dispatcher polls the active job every 30 seconds to reconcile uncertain network
responses. A timeout **never releases the active slot**: the worker might already
be processing it. Repeated submissions use the same job ID and are idempotent.
Only the completion callback frees the slot and triggers the next file.

The worker accepts at most one callback job and persists its payload/result in
SQLite on the `analysis-jobs` Docker volume before acknowledging admission.
It resumes an interrupted analysis or retries an unacknowledged result after a
restart. Callback delivery retries with bounded exponential backoff. A process
lock prevents two workers using the same volume. Run one Uvicorn process and
`MAX_CONCURRENT_ANALYSES=1`; do not scale this worker horizontally.

Callbacks use per-job bearer capabilities, bounded bodies, strict Convex validators,
checksum-verified artifacts and model validation. Replays do not publish twice or
release a newer job's slot. Deleted samples are not resurrected, and late artifacts
are cleaned up. Callback delivery must be acknowledged before the worker accepts
another job. Search-only uploads and hum recordings remain temporary and synchronous;
they are never published by this ingestion flow.

## Recovery

Fix/restart an unhealthy worker first. If inference paused the controller:

```sh
bun run library:ingest --count 800 --resume --wait
```

This retries failed entries from the SAME manifest. Successful files are retained.
Never delete the `analysis-jobs` volume while a job is active. A normal container
rebuild/restart retains it. An accepted job whose presigned artifact URL expires
during extended downtime fails safely; rerunning its manifest creates a fresh
attempt after recovery.

My Library uploads use the same callback flow: the HTTP upload returns 202 after
verification, and the reactive upload list reports waiting/analyzing/ready/failed.
The abandoned-upload cleanup only expires `reserved` uploads, not files waiting
behind the active analysis.

Convex helper triggers only run through the wrapped mutations in `convex/functions.ts`;
dashboard edits and `convex import` do not fire these triggers. Use the ingestion
APIs/scripts rather than raw database import. See [Convex trigger documentation](https://stack.convex.dev/triggers).

## Rollout status

The implementation is locally checked, but this agent's shell cannot resolve the
Convex deployment or access Docker. The additional 800 files have **not** been
uploaded/analyzed by this agent. Run the configuration, restart and ingestion steps
above on the host with Convex/R2/worker access; the batch command verifies completion.
