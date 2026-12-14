#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
export PATH=/opt/nodejs/22/bin:$PATH
exec node --disable-warning=ExperimentalWarning server.mjs
