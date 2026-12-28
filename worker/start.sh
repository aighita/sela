#!/usr/bin/env bash
set -euo pipefail

# Resolve paths from this script so it can be launched from any directory.
worker_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"

if ! command -v docker >/dev/null 2>&1; then
  echo "Docker is required to start the worker." >&2
  exit 1
fi

if ! docker compose version >/dev/null 2>&1; then
  echo "The Docker Compose plugin is required to start the worker." >&2
  exit 1
fi

if [[ ! -f "$worker_dir/.env" ]]; then
  echo "Missing $worker_dir/.env. Copy worker/.env.example to worker/.env and configure your R2 credentials first." >&2
  exit 1
fi

if ! docker info >/dev/null 2>&1; then
  echo "Docker is not running or is inaccessible. Start Docker and try again." >&2
  exit 1
fi

echo "Building and starting the worker; waiting for its health check…"
docker compose --project-directory "$worker_dir" \
  --file "$worker_dir/docker-compose.yml" \
  up --build --detach --wait --wait-timeout 600 worker

echo "Worker is ready at http://localhost:8000 (health: http://localhost:8000/health)."
