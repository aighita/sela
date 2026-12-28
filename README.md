# SameEnergyLoops (Sela)

Sela is an audio discovery app for producers, beatmakers, and sound designers. Browse a catalog of audio samples, find sounds similar to a recording, or hum a melody to find matching passages.

## What you can do

- **Explore (`/`)** — Preview and download public samples, bookmark sounds on this device, and find similar sounds from a catalog sample or a temporary audio upload. Sonic search ranks 512-dimensional CLAP embeddings using Convex vector search.
- **Hum (`/hum`)** — Sign in with Google and use the microphone on localhost or HTTPS. **Hum a melody** aligns the pitch sequence to indexed passages. **Match a sound** searches by sonic similarity. Both use temporary recordings.
- **My Library (`/library`)** — View saved sounds and manage your submissions. Successful submissions are published to Explore after analysis.
- **Embedding space (`/embeddings`)** — Explore the catalog's audio embeddings as an interactive 2D or 3D PCA projection.

## Run the standalone analyzer

You need Python 3.11+ and FFmpeg and FFprobe on your PATH, with FFmpeg's `ebur128` filter available. From the repository root, replace `/path/to/audio.wav` with a local audio file.

```sh
python3 -m venv analyzer/.venv
source analyzer/.venv/bin/activate
python -m pip install -e ./analyzer
sela analyze /path/to/audio.wav --output analyzer/output/analysis.json
```

The CLI writes versioned analysis JSON and a waveform artifact. The analysis includes tempo, beats, onsets, key, loudness, and spectral descriptors. It runs locally without service credentials. See the [analyzer guide](analyzer/README.md) for batch processing, optional embeddings, and output details.

## Run the web app

The client uses Bun (pinned to 1.4.2), Next.js, and Convex. A fresh setup needs a Convex development deployment, an R2 bucket, and Google OAuth credentials.

1. Run `bun install` from `client/` and select your Convex development deployment with `bunx convex dev --configure`.
2. Set `NEXT_PUBLIC_CONVEX_URL` in `client/.env.local` to that deployment's `.convex.cloud` URL. Configure the required R2 and Google Auth variables on the deployment and set `SITE_URL` to `http://localhost:3000`. Follow the [setup guide](docs/content/operations/setup-and-configuration.mdx) for the variable list, signing keys, and OAuth redirect.
3. From `client/`, run `bun run dev` to start Next.js and sync Convex functions. Open [http://localhost:3000](http://localhost:3000).

For uploads and microphone search, configure the [Python worker](worker/README.md). Next.js can reach a local worker at `http://127.0.0.1:8000`. Convex needs a reachable HTTPS worker origin for publication and melody jobs. See the [ingestion runbook](docs/analysis-ingestion.md) for callbacks and catalog setup. A fresh catalog starts empty, and search results require samples indexed for the relevant search mode.

## Repository layout

| Directory | Role |
| --- | --- |
| [`client/`](client/) | Next.js app and Convex backend for authentication, catalog state, and search |
| [`analyzer/`](analyzer/) | Installable Python package and `sela` command-line tool |
| [`worker/`](worker/) | FastAPI service for R2-backed analysis, melody matching, and ingestion jobs |
| [`docs/`](docs/) | Nextra documentation site and operational runbooks |
| [`cloudflare/`](cloudflare/) | Cloudflare Tunnel setup for the worker |
| [`admin/`](admin/) | Admin interface preview |
| [`typesense/`](typesense/) | Standalone Typesense scaffold |

R2 stores original audio and waveform files. Convex stores catalog records, analysis metadata, and search indexes. For catalog submissions, Convex verifies the R2 upload, dispatches analysis to the worker, and publishes successful results after the worker callback. The [storage and search guide](docs/content/platform/search-storage-and-ingestion.mdx) describes the flow and the Free Music Archive (FMA) import options.

## Development checks

From `client/`, run:

```sh
bun run lint
bun run typecheck
bun run test:convex
```

From the repository root, with the analyzer environment active, run:

```sh
python -m unittest discover -s analyzer/tests -v
```

See the [worker guide](worker/README.md#configuration-and-local-development) for worker tests and the [docs guide](docs/README.md) to run the documentation site locally.
