This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Session recovery

If browser authentication stays unresolved for 15 seconds, a shared recovery
card shows whether browser initialization, the Convex WebSocket connection or
backend authentication confirmation is pending. It never treats a timeout as
signed-out. Reload retries without changing credentials. **Reset local session**
explicitly expires Sela's auth cookies through the same-origin-only
`POST /api/session/reset`, clears only this deployment's auth storage keys, and
reloads. Accounts, samples and device bookmarks are untouched; this is local
credential recovery, not server-side session revocation. The endpoint bypasses
token-refresh middleware so it does not wait on the refresh it is recovering.
The diagnostic warning logs only state booleans and connection retry count.

## Live Hum melody searches

Melody searches now run as owner-bound Convex jobs through `@convex-dev/workpool`.
`POST /api/hum?mode=melody` returns 202 after upload/submission; `/hum` subscribes
to progress and provisional matches, with cancellation and reload recovery.
The Python worker still performs extraction/alignment. “Match a sound” remains
the synchronous audio-embedding flow.

After updating dependencies, run `bun install` and deploy Convex with
`bun --bun node_modules/convex/bin/main.js dev --once`. In the Convex deployment,
set `ANALYSIS_WORKER_URL` to the worker's **public HTTPS origin** and set
`WORKER_API_KEY` to the matching bearer secret. Convex cannot use localhost.
No new Python endpoint is required. See
[Hum implementation](../docs/content/platform/melody-search.mdx) for states,
cleanup, retry and retention behavior.

## Sela client

The client uses a white HeroUI v3 theme, Tailwind utilities and Lucide icons.
System fonts keep development and builds independent of Google Fonts.

The home route (`/`) displays 144 deterministic mock samples in a responsive,
scrollable card grid without pagination or waveform artwork. Similar sounds
are ranked by cosine similarity of mock 512D embeddings. Back retraces discovery
selections and the clear button returns to the library. Bookmarks are stored on
this device using localStorage and shared across the home and profile pages.
They are not synced to an account.

Sound cards use FlipCard: clicking or pressing Enter on a card opens playback;
flipping back stops it. The back has play/pause, seeking, looping, volume and a
live waveform from the actual audio signal (Web Audio), not a decorative waveform.
Only one preview plays at a time, and playback pauses when the tab is hidden.
Controls and bookmarks do not trigger flips. Reduced-motion preferences are honored.

The mock library now has deterministic **synthesized demo previews**, clearly
labeled on the player side; they are not original samples and do not validate
the mock analyzer metadata. Real hum matches use an authenticated, same-origin
R2 streaming endpoint with byte-range support for seeking. Original audio stays
private and requires the owning user's session; no bucket CORS changes or public
R2 URLs are needed. Deploy the updated `r2.humLibrary` query for audio source URLs.

`/auth?mode=signin` and `/auth?mode=signup` use the same Google OAuth flow.
Mode changes update browser history without reloading, with an accessible Motion
fade/slide transition between forms. The PatternWaves canvas stays mounted in its
own grid panel, above the form on mobile and beside it on desktop. `/signin` and
`/signup` redirect to the corresponding auth mode. Google automatically creates
an account on first sign-in; there is no separate password registration flow.
`/profile` shows the authenticated user's name and email from `auth.currentUser`,
with a sign-in prompt for visitors. This query derives identity on the server and
never accepts a caller-supplied user ID. Run Convex dev to push the added query.

Google credentials, JWT keys and SITE_URL must be configured on the Convex
deployment before signing in. Sample browsing does not require sign-in.

Fixtures and mappings: `src/lib/exploration.ts`. UI:
`src/components/exploration/ExplorationPage.tsx`. Run TypeScript checks with
`bun run typecheck`.

## Getting Started

### Embedding similarity

See [improve.md](../improve.md) for activation and backfill commands. Sample
clicks, uploaded-audio searches and microphone queries now use the same Convex
vector retrieval action. The worker must report `embeddings.ready: true` and
existing samples need `bun run library:embeddings` before they can be searched.
`bun run library:embeddings --verify-only` checks coverage without modifying data.
The backfill reads original R2 audio in place and never re-uploads it. New published
samples are indexed automatically, and deletion removes the index entry too.
There is no silent tempo/key fallback. Scores are cosine similarities, not match
probabilities. Microphone search is sonic similarity, not melody recognition.

For new collection ingestion, use the [trigger-driven callback flow](../docs/analysis-ingestion.md):
`library:configure-analysis`, restart the worker/deploy Convex, then
`bun run library:ingest --count 800 --wait`. It selects 800 additional licensed
tracks, uploads through Convex-issued R2 URLs and analyzes them one at a time.
My Library uploads now use this asynchronous publication flow too.

### Importing analyzed FMA tracks

From `client/`, run `bun run library:import --dry-run` to validate local analyses,
audio checksums, waveforms, and attribution before uploading anything. Then run
`bun run library:import` to import through Convex into R2.

Some FMA metadata rows have no license information. By default the importer
reports all incomplete rows and stops before remote writes. To explicitly exclude
them, use `bun run library:import --skip-missing-attribution` (also supported with
`--dry-run`, `--verify-only`, and `--repair-metadata`). Skipped tracks are listed
with their missing fields and are not uploaded or included in final verification.
No licenses are guessed, and existing imports are not removed.

After importing with that exclusion, verify the same collection with
`bun run library:verify --skip-missing-attribution`. Verification uses batches of
50 tracks, so collections larger than the backend's 100-key request limit work
without increasing query limits. Verification does not re-upload audio.

### Microphone sound search

`/hum` uses CrystalizedBall and VoicePill to capture a hum or an instrument/sample
played into the microphone. Sign-in and HTTPS (or localhost) are required.
Tap to start/stop, or use Enter/Space. Escape, tab changes and navigating away
discard an active take. Capture stops automatically after 30 seconds. The
AudioWorklet records mono PCM without monitoring microphone audio to speakers;
the client encodes a WAV compatible with the Python worker.

Set `ANALYSIS_WORKER_URL` in `client/.env.local` to the worker origin (locally
`http://127.0.0.1:8000`), and set server-only `WORKER_API_KEY` if the worker uses
one. Never expose it with a NEXT_PUBLIC_ prefix. Restart Next after env changes.
The server must be able to reach the worker; on a deployed website localhost
does not point to your laptop. Push the new functions in `convex/r2.ts` via the
Convex dev process. Existing R2 credentials on Convex need object read/write
permissions for upload and deletion; the Python worker can remain read-only.

The Next API validates authentication, same-origin requests, byte limits, PCM
format, duration and silence before uploading a temporary private R2 object.
It calls the existing worker `/analyze` endpoint, ranks features, and requests
R2 deletion on success or failure. A scheduled cleanup after 20 minutes backs
up interrupted requests; the R2 component retries remote deletion. Cancelled
takes are not uploaded. Browser mic tracks and recording nodes are cleaned up.

Matching uses pitch class, BPM, onset rate, spectral brightness and loudness,
not melodic recognition or semantic embeddings. It considers the latest 256
analysis records, returns only the signed-in user's samples, and ranks up to
12 matches. If that user's analyzed library is empty, the UI clearly labels
feature-ranked mock fixtures as demo matches. The query recording itself is
not stored as a library sample. Microphone/R2/worker integration requires live
credentials and cannot be verified by static checks alone.

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
