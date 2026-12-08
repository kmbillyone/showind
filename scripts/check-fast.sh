#!/usr/bin/env bash
# Fast local checks for the frontend and the two Cloudflare Workers.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

echo "== frontend: typecheck"
npm run typecheck
echo "== workers: typecheck"
npm run typecheck:worker
echo "== frontend: lint"
npm run lint
echo "== unit tests"
npm test
echo "== production build"
npm run build

echo "fast checks passed"
