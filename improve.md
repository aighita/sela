# Embedding-based audio similarity

## Implemented in code

- The analyzer's optional CLAP adapter is wired into both the FMA batch script and
  HTTP worker. One model is loaded per worker process, reused in eval/inference
  mode, and guarded against concurrent access to deterministic cropping state.
- Docker installs the CLAP extra in its virtual environment. Compose enables
  embeddings, mounts a trusted checkpoint read-only, and persists model/tokenizer
  caches. Missing model dependencies or weights fail startup, not silently degrade.
- Worker health exposes embedding readiness, model/checkpoint identity, dimensions
  and pooling. The website disables sonic similarity until embeddings are ready;
  melody search checks its own engine readiness.
- Worker-response parsing validates and preserves the complete normalized 512D
  vector and model metadata. Publishing new user samples requires an embedding.
- Sample clicks, search-only uploads and microphone **Match a sound** mode call
  Convex `search.similar`. **Hum a melody** uses the separate melody pipeline below.
  Cosine vector retrieval searches the entire index,
  not the newest 256 samples. There is no feature-only fallback.
- `audioEmbeddings.by_vector` indexes ready public samples only. Its namespace
  includes model, exact checkpoint SHA-256, dimensions and preprocessing/pooling
  identity. Incompatible models are never compared. Hydration checks visibility
  again so deleted/private data cannot be returned from stale search hits.
- Publishing/reimporting/backfilling/deleting updates the index transactionally.
  Reimporting older feature-only FMA analysis preserves a later embedding backfill.
- A secret-gated, paginated backfill reads existing audio from R2 through the worker
  without uploading, replacing or deleting any audio. It skips compatible rows,
  resumes after partial failures and refuses to resurrect deleted/changed samples.
- Cards show a raw similarity score, not an uncalibrated “percent match.”
  Cosine similarity is not a confidence/probability of musical relevance.
- Long audio is cropped locally to a deterministic ten-second PCM window, bypassing
  upstream's invalid module-level NumPy RNG call. Startup performs an actual
  eleven-second embedding warmup before readiness. The v2 preprocessing namespace
  prevents mixing these vectors with earlier preprocessing; backfill is resumable.
  Backfill stops immediately on an embedding-engine failure rather than repeating
  the same failure across the whole collection.

## Activate on your machine

From the repository root:

```sh
python3 scripts/prepare-clap.py
./worker/start.sh
curl http://localhost:8000/health
cd client
bun --bun node_modules/convex/bin/main.js dev --once
bun run library:embeddings --dry-run
bun run library:embeddings
bun run library:embeddings --verify-only
```

Check `embeddings.ready: true` on worker health before backfilling.
Ensure `ANALYSIS_WORKER_URL` and `WORKER_API_KEY` in `client/.env.local`
point to this worker; restart Next.js after any env changes. The existing
`ANALYSIS_INGEST_SECRET` must match Convex. No new Convex env variables are needed.
The backfill includes ready public FMA tracks and community uploads; temporary
search-only recordings are never indexed.

The checkpoint helper uses the official
[CLAP HTSAT-tiny non-fusion checkpoint](https://huggingface.co/lukewys/laion_clap/blob/main/630k-audioset-best.pt).
It never overwrites an existing checkpoint, verifies the published SHA-256 by
default, prints its hash and accepts
`--sha256 <independently-verified-checksum>`. Do not substitute a larger music
HTSAT-base checkpoint without updating the adapter/model identity. Review model
terms before a commercial release. First worker startup may download additional
Hugging Face tokenizer/text-model assets into the persistent cache and needs
outbound network access.

`worker/.env` may explicitly set `EMBEDDING_PROVIDER=clap` and
`CLAP_CHECKPOINT=/models/clap.pt`. The default Compose mount is
`worker/models:/models:ro`; `CLAP_MODEL_DIR` can override the host directory.
Docker uses Python 3.12. For local installation use a Python 3.11/3.12 virtual
environment and `pip install -e './analyzer[clap]'`, never global pip.
CLAP is installed from immutable upstream commit `1fd4c37df5ffbfcfbad5415c170bc66cf94c9994`,
which fixes the PyPI wheel's NumPy 1.23.5 pin. Docker constraints keep NumPy 1.26.4
and a matched CPU PyTorch stack, and build-time import checks catch binary errors.

To produce local FMA JSON with the same checkpoint instead:

```sh
analyzer/.venv/bin/python analyzer/scripts/analyze_fma_small.py --limit 200 \
  --embedding-provider clap --clap-checkpoint worker/models/clap.pt
```

Then import with `bun run library:import --skip-missing-attribution` from
`client/`. The existing five missing-license rows remain excluded. Backfilling
the already-imported collection is preferable: it does not re-upload anything.

## Verification and rollout status

Offline checks exercise retrieval across 300 synthetic samples (including entries
older than the previous 256 cap), namespace isolation, authentication, normalized
vector validation, ordering, publication/deletion and backfill race protection.
These establish wiring and access control, not perceptual model quality.
TypeScript and targeted lint checks pass. Twelve analyzer checks pass; the full
suite also exercises OGG encoding, which fails on this machine's FFmpeg build
because its libvorbis encoder is unavailable. Real CLAP inference and worker HTTP
integration could not be exercised without the missing model/dependencies.

Live activation is **not completed in this environment**: Docker socket access is
denied, PyPI/Hugging Face DNS is unavailable, and no CLAP checkpoint is present.
The local 200 FMA analyses still have null embeddings until regenerated/backfilled;
nothing here claims the remote collection has been embedded or quality-tested.

After activation, choose 20 representative queries, including drums, bass, melodic
loops and noisy recordings. Listen to each top 10. Rate instrumentation/timbre,
rhythm and overall usefulness on a 1–5 scale and record unacceptable matches.
Keep the checkpoint hash with evaluations; compare model revisions on the same
queries before changing the production namespace. Check an identical recording,
a similar instrument, an unrelated sound, a quiet recording and a pitch-shifted
recording. Re-run backfill after changing model/preprocessing versions.

## Follow-up work, not implemented by this change

- Segment-level vectors and matching timestamps: current embeddings use SELA's
  deterministic ten-second crop plus provider padding, not temporal local alignment. Thirty-second
  mixed FMA excerpts remain a different corpus from isolated samples/loops.
- Confidence-aware musical reranking, only if listening evaluation demonstrates
  an improvement. No unvalidated blend weights are introduced here.
- A trained hum-to-polyphonic melody embedding model and measured retrieval
  quality. The dedicated sequence-alignment baseline below is not such a model.
- Human listening benchmark results and any claim of measured retrieval quality.

References: [official CLAP implementation](https://github.com/LAION-AI/CLAP),
[Convex vector search](https://docs.convex.dev/search/vector-search),
[melody-aware hum retrieval](https://research.google/blog/the-machine-learning-behind-hum-to-search/).

## Dedicated hum retrieval

`/hum` now defaults to **Hum a melody**, not CLAP. pYIN extracts voiced pitch
from the recording; temporal harmonic CQT chroma is extracted from each catalog
file. Both use versioned 250 ms pitch-class frames. Subsequence dynamic time
warping searches all twelve transpositions, allows local 0.5–2× timing variation,
and returns the best passage's timestamps. The matching order is retained; this
is not whole-track averaged chroma or BPM/key similarity. Octave differences
are ignored. No CLAP/timbre fallback is used in melody mode.

Silence, low voiced coverage and recordings without three changing pitch classes
are rejected with actionable messages. Record 3–15 seconds of clear humming or a
single melodic instrument, without accompaniment. **Match a sound** remains the
separate CLAP mode for drums, textures and recorded loops.

New worker analyses include melody sequences. A Convex analysis trigger updates
`audioMelodies` transactionally on insert/update/delete; privacy/readiness is
checked during both candidate pagination and final hydration. Existing FMA
reimports preserve backfilled sequences. Private search recordings are temporary
and never indexed. Existing library samples need a one-time resumable backfill:

```sh
# From the repository root; rebuild to install the updated sela package.
./worker/start.sh
cd client
bun --bun node_modules/convex/bin/main.js dev --once
bun run library:melodies --dry-run
bun run library:melodies
bun run library:melodies --verify-only
```

Use the existing worker URL/API key and ingestion secret; no new credentials or
model download is required for melody search. `/health` exposes
`melody.ready` and `melody.version` after actual extraction/alignment warmup.
The Hum page checks the selected engine's readiness independently of CLAP.
Wait for bulk ingestion to finish before backfilling: both share the single
worker analysis slot. The backfill never uploads/replaces audio or CLAP vectors.

Search paginates the entire compatible melody index in bounded batches and
keeps the twelve lowest alignment distances; it does not silently truncate to
the latest 256 records. The baseline is an exhaustive scan, appropriate for the
current small collection, not a scalable millions-of-songs index. Its request
deadline fails explicitly rather than returning a partially searched corpus.
Result cards start playback at the aligned passage. Results are ranked candidates,
not calibrated confidence percentages or confirmed song identifications.

Limitations: harmonic chroma includes accompaniment, not just the lead melody;
dense mixes, similar chord patterns, percussion-only audio, drift beyond the
timing range and very short phrases can give poor results. This is a transparent
melody-aware baseline, **not Google's trained hum-to-search system**. The next
quality milestone is a fixed real humming-to-catalog listening benchmark,
followed by a licensed trained melody model/predominant-melody extractor if needed.

Offline verification: a transposed, tempo-stretched synthetic query located its
phrase after a two-second intro; silence/noise/held-note rejection, authenticated
pagination, trigger indexing, privacy, hydration, deletion and backfill race
checks passed. Type checking, targeted lint and 13 selected existing analyzer
checks passed. These checks do not establish accuracy on real FMA recordings.
Live worker/Convex deployment and backfill could not run here: localhost:8000
was unreachable and Convex DNS failed in this execution environment.

Implementation references: [pYIN](https://librosa.org/doc/0.11.0/generated/librosa.pyin.html),
[CQT chroma](https://librosa.org/doc/0.11.0/generated/librosa.feature.chroma_cqt.html),
[subsequence DTW](https://librosa.org/doc/0.11.0/generated/librosa.sequence.dtw.html).
