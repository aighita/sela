# Cloudflare R2 component setup

## Current status

Component registration, ownership records, authenticated upload URL generation,
metadata sync and download URL queries are implemented in `convex/`. Google auth
is wired as described in `AUTH_SETUP.md`. Dependencies and the official skill are
**not installed**. In this session, the supplied
skill/Markdown/LLMs URLs were inaccessible through the retrieval tools; local curl
failed DNS resolution. Bun installation also failed with `DNSResolveFailed` after
using a writable temporary/cache directory. Package installation, generated type
refresh, deployment configuration and live verification remain outstanding.

The checklist below was verified against the accessible
[official component repository](https://github.com/get-convex/r2) and
[current client implementation](https://github.com/get-convex/r2/blob/main/src/client/index.ts).
Complete it when network access is available. Read the downloaded skill before
making component-specific implementation changes.

## Setup checklist

- [ ] From the repository root, download the official Codex skill:

  ```sh
  mkdir -p .codex/skills/convex-dev-r2
  curl --fail --location https://www.convex.dev/components/cloudflare-r2/SKILL.md \
    --output .codex/skills/convex-dev-r2/SKILL.md
  ```

  Verify this is Markdown with skill instructions, rather than an HTML error page,
  read it completely, and apply its instructions. It should be available to Codex
  on the next turn. The intended path is at the repository root, not under `client/`.

- [ ] Install in the existing Bun app:

  ```sh
  cd client
  bun add @convex-dev/r2
  ```

  Preserve the current dependencies and commit the resulting package/lockfile changes
  with the component setup. Do not edit the lockfile by hand.

- [ ] Create/select an R2 bucket and bucket-scoped Object Read & Write credentials
  in Cloudflare. Record the S3 endpoint, access key ID and secret access key.

- [ ] Set the four required variables on the intended **Convex deployment** using
  its dashboard or these commands from `client/`. Replace placeholders with your
  values. Use the dashboard for secrets if you want to avoid shell history.

  ```sh
  bunx convex env set R2_BUCKET '<bucket-name>'
  bunx convex env set R2_ENDPOINT 'https://<account-id>.r2.cloudflarestorage.com'
  bunx convex env set R2_ACCESS_KEY_ID '<access-key-id>'
  bunx convex env set R2_SECRET_ACCESS_KEY '<secret-access-key>'
  ```

- [x] Register the component in `client/convex/convex.config.ts` and declare typed
  R2 environment variables. The file mounts `@convex-dev/r2/convex.config`.

- [ ] Run `bunx convex dev --once` from `client/` to register it on the development
  deployment and regenerate the API. This command deploys development functions;
  check the selected deployment first. Confirm the generated `components` object
  contains `r2`. Do not manually patch generated types.

- [x] Create `client/convex/r2.ts` with an R2 instance using generated components
  and explicit typed environment configuration.

- [x] Protect upload generation, metadata sync, metadata reads and signed download
  URLs with authenticated ownership checks. `audioFiles` stores the stable Convex
  Auth users ID. Google sign-in is configured in the source; finish the deployment
  credentials in `AUTH_SETUP.md` before testing these functions.

- [ ] For browser uploads, configure R2 CORS for GET/PUT with Content-Type headers
  and the actual application origins, including `http://localhost:3000` during
  local Next.js development. Server-to-server worker downloads do not need CORS.

## Environment variables

| Convex component | Value | Existing HTTP worker |
| --- | --- | --- |
| `R2_BUCKET` | Bucket name | `R2_BUCKET` |
| `R2_ENDPOINT` | R2 S3 endpoint | `R2_ENDPOINT_URL` |
| `R2_ACCESS_KEY_ID` | S3 access key ID | `R2_ACCESS_KEY_ID` |
| `R2_SECRET_ACCESS_KEY` | S3 secret access key | `R2_SECRET_ACCESS_KEY` |

These are deployment secrets/configuration, not `NEXT_PUBLIC_*` variables. A local
`.env.local` does not set remote Convex deployment variables. Configure the worker
separately through `worker/.env`; Convex does not share its environment with Docker.

The upstream README additionally lists `R2_TOKEN`. The current client constructor
and config validation use only the four variables above; the Cloudflare management
token is not a substitute for the S3 access key pair. Recheck the installed version
and downloaded skill for any change to this requirement.

For component-generated UUID keys without extensions, supply `filename` in the
worker request, for example `{"objectKey":"<uploaded-key>","filename":"sample.mp3"}`.
This matches the worker's existing input contract.

## Verification

1. Confirm `.codex/skills/convex-dev-r2/SKILL.md` exists at the repository root,
   contains the fetched instructions, and has been read.
2. From `client/`, run `bun pm ls` and confirm `@convex-dev/r2` is installed.
3. After generation, run `bunx tsc --noEmit -p convex/tsconfig.json`. Confirm the
   component is visible in the development Convex dashboard.
4. Through the authorized upload flow, upload one small audio sample. Confirm the
   browser PUT succeeds, the key exists in R2, and metadata appears in the component
   after its scheduled sync completes. Verify an unauthorized upload is rejected.
5. Obtain a signed download URL for that authorized key and confirm the returned
   bytes match the uploaded file.
6. Start the existing HTTP worker, check `GET /health`, then send the uploaded key
   and audio filename to `POST /analyze`. Check its analysis and waveform response.

## Upload API

The custom `api.r2.generateUploadUrl` accepts `{ filename: file.name }`, reserves
ownership, and returns `{ key, url }`. Upload the file using PUT to that URL with
its Content-Type, then call `api.r2.syncMetadata({ key })`. Metadata sync runs in
the background; read it through `api.r2.getMetadata({ key })` after completion.
Use `api.r2.getDownloadUrl({ key })` for an owner-authorized download URL.

This API needs a filename argument, so use the app's mutations directly rather
than passing it to the component's zero-argument `useUploadFile` hook. Generated
keys preserve audio extensions and can be sent directly to the HTTP worker.

No R2 upload, deployment, credential changes, or live verification was performed
in this session.

## Requested documentation endpoints

- [Component page](https://www.convex.dev/components/cloudflare-r2)
- [Markdown documentation](https://www.convex.dev/components/cloudflare-r2/cloudflare-r2.md)
- [LLMs index](https://www.convex.dev/components/cloudflare-r2/llms.txt)
- [Official skill](https://www.convex.dev/components/cloudflare-r2/SKILL.md)
