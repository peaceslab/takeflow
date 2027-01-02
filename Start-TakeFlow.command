#!/bin/sh
set -eu
cd "$(dirname "$0")"
command -v node >/dev/null || { echo "Install Node.js 22.22+ from https://nodejs.org/"; exit 1; }
exec node scripts/start.mjs
