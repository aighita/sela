# Audio analysis HTTP worker

The worker downloads an object from a configured Cloudflare R2 bucket, runs the
local analyzer, and returns JSON. Each request uses a temporary directory; the
download, decoded audio, analysis JSON and waveform files are deleted on success
or failure. Results are returned to the caller; artifacts are not uploaded to R2.

## Docker Compose

From the repository root:

```sh
cp worker/.env.example worker/.env
# Fill in the R2 endpoint, bucket and access credentials in worker/.env.
python3 scripts/prepare-clap.py
./worker/start.sh
curl http://localhost:8000/health
```

The startup script can be run from any directory. It checks Docker, Compose and
the environment file, builds the image, starts the worker in the background, and
waits up to 600 seconds for the container to become healthy. Re-running it safely
updates the existing Compose service. Stop it with
`docker compose -f worker/docker-compose.yml down` from the repository root.

The image uses Python 3.12, installs packages into an image-local virtual
environment, includes FFmpeg/FFprobe and libsndfile, and runs as a non-root user.
The build context is the repository root so both `worker/` and `analyzer/` are
included. Credentials and the audio dataset are excluded from the build context.
Compose binds port 8000 to localhost, uses a read-only root filesystem, and provides
1 GiB of temporary space with a 6 GiB memory limit. Uvicorn runs one process.
The read-only `/models` mount contains the checkpoint; a separate Docker volume
persists Hugging Face text-model/tokenizer caches. First startup needs network
access to populate these caches and may take several minutes.

R2 uses its S3-compatible endpoint and access-key credentials. See
[Cloudflare's boto3 configuration](https://developers.cloudflare.com/r2/examples/aws/boto3/).
Only read access to the configured bucket is needed. `WORKER_API_KEY` optionally
requires `Authorization: Bearer <token>` on analysis requests.

## HTTP API

For durable asynchronous analysis, see [trigger-driven ingestion](../docs/analysis-ingestion.md).
`POST /jobs` acknowledges one persisted job with HTTP 202; authenticated
`GET /jobs/{id}` reconciles admission/status. Results go to the configured Convex
callback with a per-attempt capability. The persistent `analysis-jobs` volume must
be retained across container rebuilds. Synchronous `/analyze` remains available for
temporary sound-similarity queries. Melody queries use the separate endpoints below.

`GET /health` returns HTTP 200 after startup:

```json
{"status":"ok","workerVersion":"worker-0.1.0","analysisVersion":"analysis-v1.0.0","embeddings":{"ready":true,"model":"laion/clap-htsat-tiny","modelVersion":"sha256:...","dimensions":512,"pooling":"clap-src1fd4c37:mono48k-s16le:local-seed0-rand10s-repeatpad:v2"}}
```

This endpoint checks process liveness, does not contact R2, and remains available
while audio is being analyzed. Startup validates configuration and the presence
of FFmpeg/FFprobe. Credentials and remote bucket access are validated on download.

Health also includes `melody: {ready: true, version: "pyin-query-harmonic-cqt-dtw-v1"}`
after exercising pitch extraction and alignment during startup.

`POST /melody/analyze` accepts `{objectKey, filename, query}` with the same bearer
authentication as `/analyze`. `query: true` extracts monophonic hummed pitch from
at most 30 seconds; `false` extracts the catalog harmonic chroma sequence without
running CLAP. Returns `{melody, duration}`. Insufficient voiced/changing notes
return 422. Files are downloaded temporarily and always cleaned up.

`POST /melody/match` accepts `{query: melody, candidates: [{id, melody}]}` (at most
25 candidates). Returns alignment distances, transposition and start/end seconds.
Both endpoints share the worker's analysis semaphore and return 503 when busy.
The website paginates the complete compatible Convex melody index; result cards
start at the matched passage. See [hum activation and limitations](../improve.md#dedicated-hum-retrieval).

`POST /analyze` is synchronous: keep the HTTP connection open until analysis
finishes. Configure any reverse proxy/client timeout for the expected clip length.

```sh
curl --max-time 600 http://localhost:8000/analyze \
  -H 'Content-Type: application/json' \
  -d '{"objectKey":"audio/originals/sample.mp3","assetId":"asset_123"}'
```

When using `WORKER_API_KEY`, add `-H 'Authorization: Bearer <token>'`.
`objectKey` is a key in the configured bucket, not a public URL or local path.
`assetId` is optional; the analyzer otherwise hashes the downloaded source.
For extensionless R2 keys, include `"filename":"sample.wav"`. Only the filename
extension determines the temporary filename; the R2 key never becomes a local path.
Supported formats: WAV, FLAC, MP3, AAC/M4A and OGG/Opus.

The response has two fields:

- `analysis`: the complete canonical `AnalysisResult`, including nullable
  BPM/key values, warnings and processing timings.
- `waveform`: the waveform JSON (`version`, `channels`, `points`, `peaks`).

The `analysis.artifacts.waveform` path identifies the embedded waveform; it is
not an R2 object created by the worker or a persistent URL. The caller can persist
both result and waveform. Docker Compose enables CLAP by default. A trusted
HTSAT-tiny non-fusion checkpoint must exist at `worker/models/clap.pt`; the helper
downloads the official `630k-audioset-best.pt` and prints its SHA-256. Use
the pinned published checksum (the default), or pass `--sha256 <verified-checksum>`
to override it explicitly. The checkpoint is approximately 1.86 GB. Existing
checkpoints are never overwritten. Checkpoint terms still need production review.
Do not substitute the larger music HTSAT-base checkpoints: this adapter is tiny.
Legacy checkpoint loading uses pickle metadata, so only operator-selected,
trusted model files may be mounted here; audio uploads are never model files.

The model loads once at startup, stays in evaluation/inference mode and is reused.
Startup also embeds an 11-second synthetic tone and validates the vector before
reporting readiness. SELA deterministically crops long 48 kHz PCM audio to ten
seconds using a local seeded RNG, avoiding upstream's invalid `np.random.integers`
call. The preprocessing namespace is v2; rerun backfill to replace older vectors.
The CLAP dependency uses immutable upstream revision `1fd4c37df5ffbfcfbad5415c170bc66cf94c9994`
instead of the PyPI 1.1.6 wheel's incompatible NumPy 1.23.5 pin. Docker constrains
NumPy to 1.26.4 and uses the matched CPU torch/torchaudio 2.11.0 and torchvision
0.26.0 releases. The build runs `pip check` and imports the embedding stack before
creating the image. Its PyTorch layer is cached independently of analyzer changes.
Inference is serialized within the model because deterministic cropping uses
NumPy RNG state. Missing weights/dependencies prevent successful startup; embedding
inference failure returns 503 rather than silently publishing feature-only data.
Fingerprints remain optional and null. Standalone `Settings` defaults to `none`
for analyzer-only use; Compose defaults to `clap`. Setting `EMBEDDING_PROVIDER=none`
disables sonic similarity/publication; melody search can operate independently.

For a non-Docker worker, set `CLAP_CHECKPOINT` to the host's absolute checkpoint
path rather than `/models/clap.pt`. Docker Compose reads `worker/.env` and mounts
`CLAP_MODEL_DIR` (default `worker/models`) at `/models`.

Error status codes: 401 invalid bearer token, 404 missing object, 413 oversized
download, 422 invalid request/audio or unsupported format, 502 R2 download failure,
503 worker busy (with `Retry-After`), and 500 unexpected analysis failure.
Service errors use `{"error":{"code":"...","message":"..."}}`; FastAPI
validation/authentication/busy responses use its standard `detail` field.
Retry transient 502/503 errors; invalid media needs correction.

## Configuration and local development

Environment settings are listed in `.env.example`. File-size limits are enforced
against both R2 ContentLength and streamed bytes. Downloads use bounded connection
and read timeouts with three SDK attempts. Default concurrency is one analysis;
excess concurrent requests receive 503. Raise concurrency only with sufficient
CPU/memory; the limit is per Uvicorn process.

To run without Docker, use a virtual environment from the repository root:

```sh
python3 -m venv worker/.venv
worker/.venv/bin/python -m pip install -r worker/requirements.txt
set -a
source worker/.env
set +a
worker/.venv/bin/python -m uvicorn worker.app:app --host 127.0.0.1 --port 8000
```

FFmpeg and FFprobe must be available on PATH. Python 3.11/3.12 is recommended.
The requirements install the local `sela` package from `./analyzer`; run the
install command from the repository root. Docker installs the same package
inside its virtual environment, so the worker uses the standalone library.

Tests use in-memory R2 objects and generated WAV audio; no credentials or bucket
connection are needed:

```sh
worker/.venv/bin/python -m pip install -r worker/requirements-dev.txt
worker/.venv/bin/python -m unittest discover -s worker/tests -v
```

Tests cover real analyzer responses, temporary-file cleanup, download size limits,
empty/truncated streams, R2 failures, authentication, request validation, overload,
and health while busy. HTTP request handling replaces neither a durable job queue
nor Convex worker leasing; those are separate integration steps.
