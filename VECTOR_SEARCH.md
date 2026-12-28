# Vector search and visualization in Sela

This describes the current repository implementation, not a proposed architecture.

The important distinction: **Explore searches the original 512-dimensional audio embeddings in Convex. PCA runs in a browser Web Worker only to draw the `/embeddings` map. Map coordinates are never used to rank search results.**

## 1. End-to-end overview

```text
Public sample ingestion
  My Library upload / FMA ingestion
    → Convex reserves a private file and authorizes R2 upload
    → verified upload enters the analysis state machine
    → Python worker downloads the audio temporarily from R2
    → DSP analysis + CLAP embedding + melody features
    → authenticated completion webhook to Convex
    → canonical analysis + search indexes committed; sample becomes public/ready
                          │
           ┌──────────────┴─────────────────┐
           │                                │
Explore similarity search             /embeddings visualization
  query embedding                       load public vectors in pages
    → Convex vector index                 → browser Web Worker
    → compatible 512D neighbors            → centered PCA to three axes
    → public/ready sample hydration         → Three.js dots in 2D or 3D
    → ranked sample cards                   → select a dot to inspect/play
```

The Python analyzer worker and the browser projection Web Worker are different things. The first runs on the server/in Docker and processes audio. The second runs JavaScript in the user's browser and processes vectors for display.

## 2. Where the audio vectors come from

Implementation: [analyzer/src/sela/embeddings.py](analyzer/src/sela/embeddings.py).

The `ClapProvider` uses LAION CLAP, HTSAT-tiny, non-fusion, on CPU. Each analyzed asset gets one 512-number vector:

1. FFmpeg converts the audio to mono, 48 kHz, signed 16-bit PCM.
2. For audio longer than ten seconds, the adapter selects one reproducible ten-second crop using a locally seeded random generator. Shorter audio goes through CLAP's preprocessing/padding.
3. CLAP infers an audio embedding.
4. The analyzer checks that the vector is finite and nonzero, then L2-normalizes it to unit length.

This is a learned representation of sonic characteristics, not a concatenation of BPM, key, loudness and other DSP fields. Those fields are stored separately. Currently this is **one vector per asset, not a searchable vector for every passage of the track**. A later passage outside the selected crop may therefore not be represented well.

The embedding also includes `model`, `modelVersion`, `dimensions`, `normalized` and `pooling`. `modelVersion` identifies the checkpoint by SHA-256; `pooling` identifies the preprocessing/cropping convention.

## 3. Storage, publication and indexing

Relevant code:

- [client/convex/schema.ts](client/convex/schema.ts): database tables and vector index.
- [client/convex/embedding.ts](client/convex/embedding.ts): validation and index synchronization.
- [client/convex/analysisPipeline.ts](client/convex/analysisPipeline.ts): analysis completion/publication.

The responsibilities are:

| Location | Stored data |
| --- | --- |
| R2 | Original audio and waveform JSON artifacts |
| `audioFiles` | Sample identity, ownership, visibility, processing state and analysis reference |
| `analysis` | Canonical analyzer output, including the embedding |
| `audioEmbeddings` | Search projection: asset ID, namespace and 512D vector |
| `audioMelodies` | Separate melody-search representation |
| Browser memory | Temporary PCA basis and display coordinates |

`audioEmbeddings.by_vector` is a native Convex vector index with 512 dimensions and a `namespace` filter. The namespace is the JSON encoding of:

```text
[model, modelVersion, dimensions, pooling]
```

Two vectors having 512 entries does not make them compatible: searches must also match their model/checkpoint/preprocessing namespace. Validation requires finite values, 512 entries, `normalized: true` and a squared norm within `1e-4` of one.

Successful callback processing writes the canonical analysis, synchronizes the embedding index and marks the sample `ready` and `public` in the completion transaction. Failed processing does not publish the sample. Mutation wrappers/triggers coordinate the next ingestion job; they do not perform PCA. Existing analyzed imports and embedding backfills provide other paths to populate/update the same index.

## 4. Explore: clicking “Similar sounds”

UI: [client/src/components/exploration/ExplorationPage.tsx](client/src/components/exploration/ExplorationPage.tsx).
Backend: [client/convex/search.ts](client/convex/search.ts), especially `similar`, `source` and `hydrate`.

1. Clicking a sample sets `selectedId` in the Explore component.
2. A React effect invokes the Convex action:

   ```ts
   api.search.similar({ query: { sampleId: selectedId }, limit: 60 })
   ```

3. The backend resolves the selected public, ready sample and reads its existing canonical embedding. It does **not** re-download or re-analyze that audio.
4. It validates the vector and derives its namespace.
5. `ctx.vectorSearch("audioEmbeddings", "by_vector", ...)` searches the compatible index with the full 512D query vector. It requests `limit + 1` candidates to allow for the selected sample itself.
6. Hydration resolves embedding hits to sample records. It rechecks namespace, public visibility, ready state and canonical embedding compatibility, and excludes the selected sample.
7. The response contains the selected sample and up to 60 scored matches. Filtering unavailable hits can produce fewer results; this path does not keep fetching replacement candidates.
8. The UI displays the selected sample followed by the ranked matches. Selecting another sound starts another search; local history supports going back.

Search covers the compatible index, **not just the currently loaded Explore page**. The normal non-search feed separately loads public/ready files in pages of 30 using an intersection observer.

Missing query embeddings produce an explicit backfill/search error. There is no silent fallback to a BPM/key heuristic. Searching from an existing public sample does not require sign-in; submitting a raw query embedding does.

### Scores and colors

Convex returns cosine similarity scores. For normalized vectors, cosine similarity is their dot product:

```text
score(q, x) = Σ q[i] × x[i], for i = 0 … 511
```

Higher means more similar in that embedding space, not a probability that two sounds match. The UI prints `Similarity 0.xx`, not a confidence percentage.

[SampleCard.tsx](client/src/components/exploration/SampleCard.tsx) applies fixed color bands: below `0.3` neutral, `0.3+` lime, `0.5+` green and `0.7+` emerald. These colors do not alter retrieval or ranking.

## 5. Explore: recommendations from saved sounds

`ExplorationPage` waits for authentication and local bookmark hydration before resolving its default feed. For a signed-in user with bookmarks, it calls `search.recommended`.

The current algorithm:

1. Send up to the latest 256 saved IDs from this device.
2. Consider the latest eight distinct IDs as seeds; discard seeds that are unavailable, nonpublic, not ready or missing embeddings. Older saves are not substituted for unusable seeds in that eight-ID window.
3. Run a separate namespace-filtered vector search for each usable seed, requesting 24 neighbors each.
4. Interleave those neighbor lists round-robin rather than averaging the seed vectors. This preserves different tastes instead of blending, for example, a drum favorite and a piano favorite into one centroid.
5. Deduplicate embedding hits. When the same hit appears for multiple seeds, retain its strongest retrieved score.
6. Hydrate the first 80 interleaved candidates, exclude supplied saved IDs and deduplicate by sample ID. Return at most 60 recommendations.
7. Prepend recommendations to the normal paginated feed, removing duplicates and locally saved samples from that appended portion.

The recommendation order is diversity-oriented interleaving, not a global descending-score sort. Scores across different namespaces are not calibrated against one another.

Visitors, users without usable seeds, empty results and recommendation errors fall back to the ordinary feed. Manual selected-sample/upload searches override recommendations. Changing bookmarks refreshes recommendations. Bookmarks are currently device-local (`localStorage`), not synchronized account preferences; this is not a trained personal recommendation model.

## 6. Explore uploads and Hum recordings

### Uploaded audio as a temporary search query

[POST /api/sample-search](client/src/app/api/sample-search/route.ts) handles Explore's upload-to-search flow:

1. Require authentication, validate the request and check worker health.
2. Reserve a private temporary R2 object through Convex, then upload the bytes.
3. Ask the Python worker to download/analyze that object.
4. Pass the returned embedding to `search.similar({ query: { embedding }, limit: 60 })`.
5. Return the ranked samples to Explore and release the temporary upload. Scheduled cleanup is the fallback if immediate cleanup fails.

This query's analysis is returned to the caller; it is **not published as a sample or inserted into the public search index**. Uploading through My Library is the separate publish-after-analysis workflow shown above.

### Hum has two different search engines

[POST /api/hum](client/src/app/api/hum/route.ts) also uses authenticated temporary R2 recordings:

- `mode=audio` (“Match a sound”): analyzer → CLAP embedding → `search.similar`, up to 12 matches. This seeks sonic similarity.
- Default melody mode: Next.js returns 202 after submitting an owner-bound job. [melodyJobs.ts](client/convex/melodyJobs.ts) persists progress/top matches and [melodyJobActions.ts](client/convex/melodyJobActions.ts) uses Workpool to drive extraction and batched Python alignment. The UI subscribes to provisional results and can cancel/resume the job. This seeks melodic matches, not CLAP neighbors. Convex needs a public HTTPS worker URL, not localhost.

Neither path uses PCA. A hummed version and an instrumental original can share a melody while sounding very different to CLAP; this is why melody matching is separate. Melody matching still exhaustively scans eligible sequences in batches of ten; background execution improves responsiveness/recovery, not the underlying algorithm's complexity.

## 7. Where PCA runs and how `/embeddings` works

PCA runs **on the user's device, inside a JavaScript Web Worker**, not in Convex, Next.js API routes or the Python analyzer container.

The three main files are:

- [EmbeddingsPage.tsx](client/src/components/embeddings/EmbeddingsPage.tsx): fetch vectors and coordinate projection jobs.
- [projection.worker.ts](client/src/components/embeddings/projection.worker.ts): run projection work off the main UI thread and retain the preview basis.
- [embedding-projection.ts](client/src/lib/embedding-projection.ts): implement centered PCA and projection math.

### Loading and progressive dots

1. The page subscribes to `api.search.embeddingPage` and automatically consumes all pages, 25 embedding records per request. This is not limited to the newest 256 samples.
2. Convex returns only currently public, ready files with compatible canonical embeddings; it also checks the canonical analysis belongs to the file. Invalid/unavailable entries can make a returned page shorter than 25.
3. The browser groups results by namespace and projects one compatible space at a time. The largest group is the default; controls appear when multiple spaces exist.
4. The page creates a persistent module worker with `new Worker(new URL("./projection.worker.ts", import.meta.url), { type: "module" })`.
5. Early rows fit a preview PCA basis. Later arrivals are projected onto that basis; the worker can refit if the early basis had too few axes. The page keeps one active job and coalesces incoming updates into the latest pending job.
6. Dots appear progressively with staggered entrance animation. A corner indicator shows loading/finalization progress; loading does not replace the whole viewer.
7. After all pages arrive, the worker refits PCA using the complete loaded namespace and computes explained variance. The same final-refit mechanism also runs for subsequent fully loaded corpus changes.

### The PCA calculation

`fitEmbeddingProjection`:

1. Sorts rows by stable sample ID and verifies compatible, finite, equally sized vectors.
2. Computes the mean embedding and subtracts it from each vector (centering).
3. Finds up to three principal axes using power iteration over the centered data's `XᵀX` operation, without allocating a dense covariance matrix.
4. Orthogonalizes each axis against previous axes. Deterministic initial directions and a consistent sign convention make repeated calculations on the same corpus reproducible.
5. Projects each centered vector onto PC1, PC2 and PC3 using dot products.
6. Computes each component's share of total variance.
7. Applies one uniform display scale, placing the largest absolute coordinate at six. It does not independently stretch axes.

With too few samples or no meaningful variance, there may be fewer than three useful axes; remaining coordinates stay zero. The iterative numerical solver is an approximation, not a full exact eigendecomposition.

### Rendering the result

[EmbeddingScene.tsx](client/src/components/embeddings/EmbeddingScene.tsx) uses Three.js through `@react-three/fiber` and helpers from `@react-three/drei`:

- 3D uses `[PC1, PC2, PC3]`, a perspective camera and orbit controls.
- 2D uses `[PC1, PC2, 0]`, an orthographic camera and pan/zoom controls. Switching modes does not train a different embedding or require a separate two-component PCA fit.
- Dots are instanced spheres. Color indicates sample category, not similarity score.
- Hover shows the sample name; click selects it. `library.saved` hydrates that selected public sample for its playback/download card. Clicking a dot does not itself run a nearest-neighbor search.

## 8. What the map does—and does not—mean

PCA preserves directions of greatest global variance, not every nearest-neighbor relationship. Two nearby dots can be less similar in 512D than they look in 2D/3D. Always use the full-vector search for ranked similarity results.

PC1/PC2/PC3 are learned projection axes, **not BPM, pitch class, loudness or named musical qualities**. The displayed variance percentage describes how much of the corpus variance fits into the visible components, not search accuracy.

Coordinates and the PCA basis exist only in browser memory. They are not persisted to Convex or R2, and are not generated by the analyzer. The current implementation uses PCA, not UMAP or t-SNE. Corpus changes can change the basis, positions and uniform scale; the preview can also move when finalized. This is an exploratory map, not a permanently anchored atlas.

## 9. Practical limitations and next improvements

- **Audio coverage:** replace single-crop asset vectors with multiple segment embeddings and aggregate/deduplicate results by asset for better long-track matching.
- **Search evaluation:** measure retrieval quality with representative audio pairs and listening judgments. A greener badge is not evidence of objective correctness.
- **Candidate filtering:** current bounded neighbor requests may return fewer results after visibility/save filtering. Oversampling or refill strategies could improve coverage.
- **Personalization:** account-backed bookmarks, feedback and evaluated reranking could replace the current device-local seed heuristic.
- **Visualization scale:** every eligible vector is sent to the browser, and PCA cost grows with corpus size. Persisted/versioned server-side projections or sampled/level-of-detail loading could improve larger collections and stable navigation.
- **Freshness:** Convex list queries are reactive, but similarity/recommendation actions return snapshots. They are rerun by UI state changes, not continuously subscribed ranked searches.

None of these changes requires searching PCA coordinates: canonical embeddings and display projections should remain separate.
