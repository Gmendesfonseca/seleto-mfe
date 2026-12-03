#!/bin/sh
# Writes /config.js for the host and the proxy rules for nginx at container start, so one image can
# point at any backend.
#   SELETO_API_URL                    API base URL as the browser reaches it (default http://localhost:3000/api/v1)
#   SELETO_USE_FIXTURES               "true" renders built-in fixtures (default: true when SELETO_API_URL is unset)
#   SELETO_VACANCY_ID                 vacancy opened by the sidebar link (default: first vacancy the API lists)
#   SELETO_NOTIFICATIONS_SOCKET_URL   Phoenix socket for live status updates
#   SELETO_MARKETPLACE_URL            marketplace base URL as this container reaches it; proxied at /marketplace-api/
#   SELETO_LEDGER_URL                 ledger base URL as this container reaches it; GET /ledger-api/balances/{account} only
set -eu

CONFIG=/usr/share/nginx/html/config.js
PROXY=/etc/nginx/seleto/proxy.conf
API_URL="${SELETO_API_URL:-}"
VACANCY="${SELETO_VACANCY_ID:-}"
SOCKET_URL="${SELETO_NOTIFICATIONS_SOCKET_URL:-}"
MARKETPLACE_URL="${SELETO_MARKETPLACE_URL:-}"
LEDGER_URL="${SELETO_LEDGER_URL:-}"

FIXTURES="${SELETO_USE_FIXTURES:-}"
if [ -z "$FIXTURES" ]; then
  if [ -z "$API_URL" ]; then FIXTURES=true; else FIXTURES=false; fi
fi

jq -n \
  --arg apiUrl "${API_URL:-http://localhost:3000/api/v1}" \
  --arg vacancy "$VACANCY" \
  --arg socketUrl "$SOCKET_URL" \
  --argjson fixtures "$FIXTURES" \
  '{apiUrl:$apiUrl, useFixtures:$fixtures} + (if $vacancy == "" then {} else {vacancyId:$vacancy} end)
   + (if $socketUrl == "" then {} else {notificationsSocketUrl:$socketUrl} end)
   | "window.__SELETO_CONFIG__ = " + tojson + ";"' -r > "$CONFIG"

# The upstream is held in a variable so nginx resolves it per request: a service that is not up yet
# at container start does not stop the proxy from loading. The resolver is the first one the
# container itself uses.
RESOLVER=$(awk '/^nameserver/ { print $2; exit }' /etc/resolv.conf)
mkdir -p "$(dirname "$PROXY")"
{
  echo "resolver ${RESOLVER:-127.0.0.11} valid=10s ipv6=off;"

  if [ -n "$MARKETPLACE_URL" ]; then
    # Only the browser-facing marketplace routes pass; the webhook and health routes stay internal.
    cat <<RULES
set \$marketplace_upstream "${MARKETPLACE_URL%/}";
location ~ ^/marketplace-api/(gigs(/[^/]+/(bids(/[^/]+/accept)?|escrow(/fund|/release)?))?)\$ {
  rewrite ^/marketplace-api/(.*)\$ /\$1 break;
  proxy_pass \$marketplace_upstream;
}
RULES
  fi
  echo 'location /marketplace-api/ { return 404; }'

  if [ -n "$LEDGER_URL" ]; then
    cat <<RULES
set \$ledger_upstream "${LEDGER_URL%/}";
location ~ ^/ledger-api/balances/([A-Za-z0-9:_-]+)\$ {
  if (\$request_method != GET) { return 405; }
  rewrite ^/ledger-api/(.*)\$ /\$1 break;
  proxy_pass \$ledger_upstream;
  proxy_set_header Authorization "";
}
RULES
  fi
  echo 'location /ledger-api/ { return 404; }'
} > "$PROXY"
