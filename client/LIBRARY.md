# Real audio library

Explore reads Convex `audioFiles` with `visibility=public` and `status=ready`.
It loads more results automatically while scrolling; there are no pagination controls.
Audio and waveform JSON live in R2. Canonical analyses and waveform peaks live in
Convex. No mock-library fallback is used in Explore, Profile, or Hum.

## Local services and configuration

The worker is expected at `http://localhost:8000`. Next.js connects to it through
server-only `ANALYSIS_WORKER_URL` and `WORKER_API_KEY` (if enabled in the worker).
The worker and Convex must use the same R2 bucket, endpoint and credentials.
Convex calls its endpoint setting `R2_ENDPOINT`; the worker calls it
`R2_ENDPOINT_URL`.

`ANALYSIS_INGEST_SECRET` must be the same random server-only value in
`client/.env.local` and the Convex deployment. A value has been generated locally.
Never expose it with a `NEXT_PUBLIC_` prefix. It authorizes the server/importer to
persist successful analyses; a browser cannot fabricate a ready sample.

From `client/`, when network access is available:

```sh
bun run library:configure
bun --bun node_modules/convex/bin/main.js dev --once
bun run library:import --dry-run
bun run library:import
bun run library:verify
```

`library:configure` sends only the ingestion secret to Convex through stdin.
It does not print the secret or change other environment variables. Restart
Next.js after environment configuration if necessary.

## FMA import

The importer reads `data/fma_small_analyzed/summary.json`, original MP3s under
`data/fma_small`, and attribution/license/source metadata from
`data/fma_metadata/raw_tracks.csv`. It validates all originals against their
analyzed SHA-256 asset IDs before writing anything.

MP3 keys are `fma_small/000/000002.mp3` (and corresponding source filenames).
Waveforms use `<audio-key>.waveform.json`. The original hash asset ID is replaced
with the Convex `audioFiles` ID in the canonical analysis document.
All R2 operations are controlled by Convex's R2 component: `fma.prepare` verifies
existing objects and issues narrowly scoped signed upload URLs. The importer
uploads through those URLs, then `fma.finish` verifies the actual bytes, syncs
the component's audio/waveform metadata, and publishes the analysis. The importer
does not read `worker/.env` or need R2 credentials. It only needs the Convex URL
and the server-only ingestion secret.

Importing again updates the same documents without duplicates and reuses R2
objects with matching checksums. It refuses to overwrite different objects.
After import, `fmaStatus.verify` confirms all 50 ready public analyses and both
R2 component metadata entries per track, including the expected byte sizes.
`library:verify` runs only this read-only check, without uploading or changing
documents. On failure it reports each affected key's ready state and expected
versus actual sizes. A final-verification failure does not undo completed imports.

If waveform metadata is missing or has no byte size, deploy the current Convex
functions and run `bun run library:repair-metadata`. This checks each existing
audio/waveform SHA-256, synchronizes component metadata sequentially, and fills
missing HEAD byte sizes from the verified GET stream. It never uploads, replaces,
or deletes R2 objects and does not alter the published analyses. It ends by
running the normal verification. If an object really is missing, it stops and
reports that key instead of treating missing metadata as success.

Each FMA recording has its own artist license; attribution and license labels are
displayed on the cards. Importing does **not** grant rights for unrestricted
commercial use or sampling. Review each track’s license before using the dataset
in a public/commercial product. The importer uses original metadata, not inferred
track names or fabricated instrument classifications.

## User uploads

The Profile upload form requires sign-in and confirmation that the user has the
rights to share the audio publicly. Supported formats: WAV, MP3, FLAC, M4A, AAC,
OGG, OPUS; maximum 25 MB and 10 minutes. Samples are initially private and
analyzing. The Next server uploads to R2, asks the worker to analyze the object,
persists the waveform, then atomically stores the analysis and publishes the
sample. Failure never adds a card to Explore; cleanup deletes the failed audio
and waveform, with a scheduled 20-minute backup for interrupted uploads.

Explore's **Find similar sounds** upload is separate: `/api/sample-search`
reserves a private `queries/samples/` object, analyzes it, ranks existing ready
public samples, and deletes the temporary upload. It never stores the analysis
or publishes a library sample. A 20-minute scheduled cleanup covers interrupted
requests. The results can be saved/downloaded or used to explore further related
library samples; the query audio itself cannot be saved as a library bookmark.
Profile's **Add to my samples** uses `/api/samples` and displays the user's ready
samples in a separate gallery as well as publishing them in Explore.

Explore cards have download controls on both faces. Downloads stream the
original file through the same access-checked audio route, with an attachment
filename. Existing attribution/license restrictions still apply.

The profile shows the latest 100 upload states. Bookmarks remain browser-local.
Display names and profile photos are edited on the profile page. Profile images
(JPG/PNG/WebP, at most 2 MB) are stored in Convex file storage; audio stays in R2.

## Hum and health

`/api/analyzer/health` proxies the worker’s `/health` with a four-second timeout
and no caching. Hum polls every 15 seconds and blocks starting new recordings
while the worker is offline, without interrupting a take already in progress.
Health is worker liveness, not a guarantee that R2 credentials work or that an
analysis slot is available. Both Hum and sample uploads check health again on
the server before uploading.

Hum recordings are temporary private R2 objects, deleted after analysis with
scheduled backup cleanup. Matches come from the latest 256 ready public samples
and are ranked by canonical audio features, not exact melody recognition. The
current analyzer does not produce embeddings; Explore falls back to the same
feature comparison when embeddings are absent. This bounded candidate pool is
an MVP limit; a larger catalogue should add indexed/vector retrieval.

## Verification

1. Run `bun run typecheck` and `bun run library:import --dry-run`.
2. After importing, Explore should show the 50 FMA tracks, their real artist
   names/licenses, and original MP3 playback. Scroll to load the entire collection.
3. Check `/api/analyzer/health` and the Hum status. Stop the worker: Hum should
   report offline and prevent starting a new take. Start it: the status recovers.
4. Record a hum. Verify actual worker activity, real-library matches, and eventual
   cleanup of the temporary `queries/hum/` object.
5. Upload from Explore: results should rank real samples and the query must not
   appear in the public library or your profile. Then upload a supported sample
   from Profile. It must not appear while analyzing or after a
   failed analysis; after success, it should appear and play in Explore.
6. Change your display name and upload a profile picture. Save and reload; both
   should persist and update the header avatar/name.

No live import has completed from the agent sandbox: Convex DNS resolution and
connections to the running local Docker worker are blocked there. The dry run
is verified; live R2 writes/deployment/import require working network access.
