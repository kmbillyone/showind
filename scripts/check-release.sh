#!/usr/bin/env bash
# The gate before deploying the frontend to Cloudflare.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

"$ROOT/scripts/check-fast.sh"
echo "== production build"
npm run build:production

echo "release checks passed"
