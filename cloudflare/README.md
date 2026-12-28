# Analyzer tunnel

The remotely managed Cloudflare Tunnel uses `cloudflare/.env` for its
`TUNNEL_TOKEN` (also accepts `CLOUDFLARE_TUNNEL_TOKEN`). It joins the worker's `worker_default` Docker network,
so its origin is **`http://worker:8000`**, not `localhost:8000` inside the tunnel
container. The host's analyzer port remains bound to `127.0.0.1:8000`.

Start from the repository root:

```sh
./scripts/start-worker-and-tunnel.sh
```

This starts the existing worker Compose project, waits for its health check,
then starts the tunnel Compose project. It refuses to expose the worker unless
`WORKER_API_KEY` is set in `worker/.env`. Set the same key in `client/.env.local`
and in the deployed Next.js environment. `/health` remains public; `/analyze`
requires `Authorization: Bearer <WORKER_API_KEY>`.

In Cloudflare's tunnel configuration, add or edit the published application:

- Hostname: your chosen analyzer hostname.
- Service type: HTTP.
- Service URL: `worker:8000` (equivalent to `http://worker:8000`).

The tunnel token runs an existing remotely managed tunnel; it does not grant
permission to edit its hostname routing from this repository. Configure routing
in the Cloudflare dashboard. See [Cloudflare routing documentation](https://developers.cloudflare.com/tunnel/concepts/routing/).

Verify the connector and public route:

```sh
docker compose -p cloudflare -f cloudflare/docker-compose.yml logs --tail=50 cloudflared
curl https://YOUR_ANALYZER_HOSTNAME/health
```

Then set `ANALYSIS_WORKER_URL=https://YOUR_ANALYZER_HOSTNAME` on the Next.js
server, without `/analyze` or `/health` suffixes. Restart Next.js after changing
local environment variables. Browser requests still use Next's same-origin
routes; neither the bearer key nor R2 credentials should reach the browser.

Keep the worker/tunnel tokens private. Cloudflare Access can provide additional
restrictions, but if enabled its service-token headers must also be configured
in the analyzer client; interactive browser-only Access will block server calls.
