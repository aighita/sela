# Google sign-in and R2 setup

## Implemented source

R2 registration and ownership checks were added first, followed by Google Convex
Auth. The app now has auth tables, Google provider configuration, Convex HTTP auth
routes, Next.js server/client auth providers, `src/proxy.ts`, a `/signin` page, and
sign-in/sign-out controls on the public home page. R2 endpoints require a signed-in
owner. Ownership uses `getAuthUserId`, not a session-dependent JWT identifier.

Dependencies are declared in `package.json` but installation failed because the
registry cannot be resolved here. The lockfile and generated Convex files still
need regeneration. The official R2 skill download is also blocked; see
`CLOUDFLARE_R2_SETUP.md`. No live deployment was changed.

## Finish deployment setup

1. Complete the official R2 skill download and read it, then run `bun install`
   from `client/`. The manifest includes R2, Convex Auth and `@auth/core@0.41.1`.
   The dependency versions reflect the official source reviewed for this setup;
   Bun will record the resolved versions in its lockfile.
2. Configure the four R2 variables from `CLOUDFLARE_R2_SETUP.md` on the intended
   Convex development deployment. The bucket needs browser GET/PUT CORS for your
   application origins. The existing HTTP worker has separate environment config.
3. Create a Google OAuth Web Application client. Set its authorized origin to
   `http://localhost:3000` and its redirect URI to
   `https://<your-deployment>.convex.site/api/auth/callback/google`. Use your
   deployment's actual HTTP Actions URL, not its `.convex.cloud` URL. Configure
   consent-screen test users while the Google app is in testing mode.
4. Set these variables in that Convex deployment's dashboard:

   | Variable | Value |
   | --- | --- |
   | `SITE_URL` | `http://localhost:3000` for development; your app origin in production |
   | `AUTH_GOOGLE_ID` | Google OAuth client ID |
   | `AUTH_GOOGLE_SECRET` | Google OAuth client secret |
   | `JWT_PRIVATE_KEY` | Private signing key from the generated file |
   | `JWKS` | Public JSON key set from the generated file |

   Signing keys were generated locally in `client/.env.auth.generated` with mode
   0600. This file is ignored by Git. Copy the values into the dashboard, omitting
   shell quotation marks. Treat JWT_PRIVATE_KEY as a secret. To generate keys in
   another checkout, run `bun run auth:generate-keys`; exclusive file creation
   prevents accidental overwriting. Do not rotate keys on an existing deployment
   simply to repeat setup.
5. Retain the app's existing `.env.local` and ensure `NEXT_PUBLIC_CONVEX_URL`
   targets that deployment. R2 credentials and Google secrets belong in Convex,
   not browser-public environment variables.
6. Run `bun --bun node_modules/convex/bin/main.js dev --once` from `client/` to
   register the component, auth routes and schema and regenerate the API and
   environment types. This changes the selected development deployment. All
   variables declared in `convex.config.ts` must be configured first.
7. Run `bun run typecheck`, `bun run test:convex`, and
   `bun --bun node_modules/next/dist/bin/next dev` from `client/`.

Do not run the automatic auth initializer over these manually configured files:
it is not necessary and may replace the Google provider configuration.

## Verification

- Visit `/signin`, continue with Google, and confirm you return to the home page
  with a Sign out button. Refresh the page and confirm the session persists.
- Sign out and confirm upload URL generation is rejected without authentication.
- Sign in, request `r2:generateUploadUrl` with an audio filename, PUT the audio,
  and call `r2:syncMetadata`. Confirm an `audioFiles` ownership record and component
  metadata exist. Obtain a signed URL using `r2:getDownloadUrl`.
- Sign in as another user and verify metadata, download URL and sync requests for
  the first user's key fail. Sign back in as the owner and confirm access still
  works after the new login session.
- Send the uploaded R2 key to the existing worker and verify analysis/waveform
  output. This requires configuring and running that worker separately.

The Convex test suite covers anonymous rejection, server-generated upload keys,
ownership reservation, filename validation, cross-user access denial, and access
across different sessions. It signs URLs locally and uses Convex component test
registration; it does not upload real objects or require real credentials.

## References

- [Convex Auth manual setup](https://labs.convex.dev/auth/setup/manual)
- [Google provider setup](https://labs.convex.dev/auth/config/oauth/google)
- [Next.js auth setup](https://labs.convex.dev/auth/setup)
- [R2 source and documentation](https://github.com/get-convex/r2)

Convex Auth's server-side Next.js support is experimental. This project uses
Next.js 16's `proxy.ts` convention with the Convex auth middleware helper. Browse
and sign-in routes remain public; authorization is enforced by Convex functions.
