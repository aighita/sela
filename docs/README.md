# Sela documentation

Nextra documentation for the actual Sela implementation: Python analyzer, worker,
Convex/R2 ingestion, sonic and melody search, client behavior and operations.

The former forward-looking analyzer specification has been rewritten. Proposed
work is separated into **Future improvements**, and business experiments into
**Promotion & revenue**. Deployment status and quality are not inferred from
the presence of code.

## Run locally

From `docs/`:

```sh
bun install
bun run dev --port 3002
```

Open [http://localhost:3002](http://localhost:3002). A separate port avoids
colliding with the client development server.

## Build

```sh
bun run build
```

Content lives in `content/**/*.mdx`; adjacent `_meta.js` files define navigation.
Existing topic URLs are retained even where a page's scope/title has changed.
The homepage links to setup, current capabilities, future work and business plans.

Maintain examples against source code. Distinguish local analyzer partial success
from publication requirements, temporary search uploads from public submissions,
and implemented retrieval from measured relevance. Keep credentials out of docs.

`analysis-ingestion.md` is an additional repository runbook; the documentation
site's canonical ingestion/setup pages are under `content/platform/` and
`content/operations/`. `../improve.md` retains implementation notes from the
embedding/hum work and is not evidence of current live deployment state.
