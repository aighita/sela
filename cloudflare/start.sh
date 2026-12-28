#!/usr/bin/env bash
set -euo pipefail

tunnel_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
project_dir="$(cd -- "$tunnel_dir/.." && pwd)"

if ! command -v docker >/dev/null 2>&1 || ! docker compose version >/dev/null 2>&1; then
  echo "Docker with Compose is required." >&2
  exit 1
fi
if [[ ! -f "$tunnel_dir/.env" || ! -f "$project_dir/worker/.env" ]]; then
  echo "Configure cloudflare/.env and worker/.env before starting the tunnel." >&2
  exit 1
fi
# Never expose an unauthenticated analyzer. Inspect only whether a value exists,
# without evaluating the env file as shell code or printing its secrets.
if ! awk '/^[[:space:]]*WORKER_API_KEY[[:space:]]*=/ { sub(/^[^=]*=[[:space:]]*/, ""); sub(/[[:space:]]+#.*$/, ""); gsub(/^[[:space:]"\047]+|[[:space:]"\047]+$/, ""); if (length($0) > 0) found=1 } END { exit !found }' "$project_dir/worker/.env"; then
  echo "Set WORKER_API_KEY in worker/.env and the same value in client/.env.local before exposing the analyzer." >&2
  exit 1
fi
if ! docker info >/dev/null 2>&1; then
  echo "Docker is stopped or inaccessible. Start Docker Desktop and run this script from your terminal." >&2
  exit 1
fi

echo "Starting the authenticated worker on port 8000…"
docker compose --project-name worker --project-directory "$project_dir/worker" \
  --file "$project_dir/worker/docker-compose.yml" \
  up --build --detach --wait --wait-timeout 600 worker

echo "Starting Cloudflare Tunnel on the worker network…"
docker compose --project-name cloudflare --project-directory "$tunnel_dir" \
  --env-file "$tunnel_dir/.env" --file "$tunnel_dir/docker-compose.yml" \
  up --detach cloudflared

echo "Tunnel container started. Set its published application origin to http://worker:8000 in Cloudflare."
echo "Verify the public hostname's /health endpoint, then set ANALYSIS_WORKER_URL to its HTTPS URL on the Next.js server."
echo "Inspect tunnel connections: docker compose -p cloudflare -f $tunnel_dir/docker-compose.yml logs --tail=50 cloudflared"
