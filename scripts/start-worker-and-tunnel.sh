#!/usr/bin/env bash
set -euo pipefail

# Start the analyzer and Cloudflare Tunnel from any working directory.
# The shared launcher validates credentials, starts the worker, waits for
# /health, then starts cloudflared on the worker's Docker network.
script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
project_dir="$(cd -- "$script_dir/.." && pwd)"

exec bash "$project_dir/cloudflare/start.sh"
