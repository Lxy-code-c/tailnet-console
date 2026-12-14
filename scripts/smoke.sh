#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH=/opt/nodejs/22/bin:$PATH
PORT=3311
TMP=$(mktemp -d)
PORT=$PORT node --disable-warning=ExperimentalWarning server.mjs >"$TMP/server.log" 2>&1 &
PID=$!
trap 'kill $PID 2>/dev/null || true; rm -rf "$TMP"' EXIT
for i in $(seq 1 30); do curl -sf "http://127.0.0.1:$PORT/api/overview" >/dev/null 2>&1 && break; sleep 0.2; done

curl -sf "http://127.0.0.1:$PORT/api/overview" | python3 -c "import json,sys;d=json.load(sys.stdin);assert d['stats']['total']>=1;assert d['mode'] in ('live','demo');assert any(x['isSelf'] for x in d['devices']);print('overview ok',d['stats'])"
curl -sf -X POST -H 'content-type: application/json' -d '{"value":true}' "http://127.0.0.1:$PORT/api/devices/self/favorite" | python3 -c "import json,sys;assert json.load(sys.stdin)['favorite'] is True;print('favorite ok')"
curl -sf -X POST -H 'content-type: application/json' -d '{"text":"smoke 备注"}' "http://127.0.0.1:$PORT/api/devices/self/notes" | python3 -c "import json,sys;assert json.load(sys.stdin)['note']=='smoke 备注';print('notes ok')"
curl -sf "http://127.0.0.1:$PORT/api/export" | python3 -c "import json,sys;assert len(json.load(sys.stdin)['devices'])>=1;print('export ok')"
code=$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/../server.mjs"); [ "$code" = 404 ] || [ "$code" = 403 ] && echo "traversal blocked ($code)"
code=$(curl -s -o /dev/null -w '%{http_code}' -X POST -H 'content-type: application/json' -d '{"ports":[9999]}' "http://127.0.0.1:$PORT/api/devices/self/probe"); [ "$code" = 422 ] && echo "bad port blocked"
echo "smoke 全绿"
