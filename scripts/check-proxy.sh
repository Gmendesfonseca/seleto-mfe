#!/bin/sh
# Starts the image against a stub upstream and checks which marketplace and ledger paths the
# same-origin proxy lets through and which it blocks.
#   scripts/check-proxy.sh [image]      (default: seleto-mfe)
set -eu

IMAGE="${1:-seleto-mfe}"
NAME="seleto-proxy-check-$$"
PORT="${PROXY_CHECK_PORT:-18180}"
STUB="$(mktemp -d)"
FAILED=0

cleanup() {
  docker rm -f "$NAME-web" "$NAME-stub" >/dev/null 2>&1 || true
  docker network rm "$NAME" >/dev/null 2>&1 || true
  rm -rf "$STUB"
}
trap cleanup EXIT

cat > "$STUB/stub.mjs" <<'JS'
import { createServer } from 'node:http';
const port = Number(process.argv[2]);
createServer((req, res) => {
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify({ stub: port, method: req.method, url: req.url, auth: req.headers.authorization ?? null }));
}).listen(port, '0.0.0.0');
JS

docker network create "$NAME" >/dev/null
docker run -d --name "$NAME-stub" --network "$NAME" -v "$STUB:/s:ro" node:24.11.0-alpine \
  sh -c 'node /s/stub.mjs 9000 & node /s/stub.mjs 9001 & wait' >/dev/null
docker run -d --name "$NAME-web" --network "$NAME" -p "127.0.0.1:$PORT:80" \
  -e SELETO_MARKETPLACE_URL="http://$NAME-stub:9000" \
  -e SELETO_LEDGER_URL="http://$NAME-stub:9001" "$IMAGE" >/dev/null

for _ in $(seq 1 30); do
  curl -fs -o /dev/null "http://127.0.0.1:$PORT/config.js" && break
  sleep 1
done

# check METHOD PATH EXPECTED_STATUS [EXPECTED_UPSTREAM_URL]
check() {
  status=$(curl -s -o /tmp/proxy-check-body.$$ -w '%{http_code}' -X "$1" -H 'Authorization: Bearer token' "http://127.0.0.1:$PORT$2")
  upstream=$(jq -r '.url // empty' /tmp/proxy-check-body.$$ 2>/dev/null || true)
  if [ "$status" = "$3" ] && [ "$upstream" = "${4:-}" ]; then
    echo "ok   $1 $2 -> $status ${upstream:+(upstream $upstream)}"
  else
    echo "FAIL $1 $2 -> $status upstream='${upstream}' (expected $3 '${4:-}')"
    FAILED=1
  fi
  rm -f /tmp/proxy-check-body.$$
}

echo "== allowed"
check GET /marketplace-api/gigs 200 /gigs
check POST /marketplace-api/gigs 200 /gigs
check GET /marketplace-api/gigs/7/bids 200 /gigs/7/bids
check POST /marketplace-api/gigs/7/bids 200 /gigs/7/bids
check POST /marketplace-api/gigs/7/bids/3/accept 200 /gigs/7/bids/3/accept
check GET /marketplace-api/gigs/7/escrow 200 /gigs/7/escrow
check POST /marketplace-api/gigs/7/escrow/fund 200 /gigs/7/escrow/fund
check POST /marketplace-api/gigs/7/escrow/release 200 /gigs/7/escrow/release
check GET /ledger-api/balances/escrow%3A7 200 /balances/escrow:7
check GET /ledger-api/balances/candidate_payable:person-1 200 /balances/candidate_payable:person-1

echo "== blocked"
check POST /marketplace-api/webhooks/psp 404
check GET /marketplace-api/health 404
check GET /marketplace-api/gigs/7 404
check POST /ledger-api/balances/escrow:7 405
check DELETE /ledger-api/balances/escrow:7 405
check GET /ledger-api/entries 404
check GET /ledger-api/invariants 404
check GET /ledger-api/health 404
check GET /ledger-api/balances/a/b 404

[ "$FAILED" = 0 ] && echo "proxy check passed" || { echo "proxy check FAILED"; exit 1; }
