#!/bin/sh
# Writes /config.js for the host at container start, so one image can point at any API.
#   SELETO_API_URL           API base URL as the browser reaches it (default http://localhost:3000/api/v1)
#   SELETO_API_TOKEN         bearer token handed to the ranking remote
#   SELETO_LOGIN_EMAIL/_PASSWORD
#                            alternative to the token: sign in at start and use the first vacancy found
#   SELETO_API_INTERNAL_URL  API base URL as this container reaches it (default: SELETO_API_URL)
#   SELETO_USE_FIXTURES      "true" renders built-in fixtures (default: true when SELETO_API_URL is unset)
#   SELETO_NOTIFICATIONS_SOCKET_URL
#                            Phoenix socket URL for live status updates, e.g. ws://localhost:15400/socket
#                            (default: no live updates)
#   SELETO_VACANCY_ID        vacancy opened by the sidebar link (default: first vacancy of the login)
set -eu

CONFIG=/usr/share/nginx/html/config.js
API_URL="${SELETO_API_URL:-}"
INTERNAL_URL="${SELETO_API_INTERNAL_URL:-$API_URL}"
TOKEN="${SELETO_API_TOKEN:-}"
VACANCY="${SELETO_VACANCY_ID:-}"
SOCKET_URL="${SELETO_NOTIFICATIONS_SOCKET_URL:-}"

if [ -n "${SELETO_LOGIN_EMAIL:-}" ] && [ -z "$TOKEN" ]; then
  body=$(jq -n --arg e "$SELETO_LOGIN_EMAIL" --arg p "${SELETO_LOGIN_PASSWORD:-}" '{email:$e,password:$p}')
  for _ in $(seq 1 30); do
    TOKEN=$(wget -qO- --header='Content-Type: application/json' --post-data="$body" \
      "$INTERNAL_URL/auth/signin" 2>/dev/null | jq -r '.accessToken // empty' || true)
    [ -n "$TOKEN" ] && break
    sleep 2
  done
  [ -n "$TOKEN" ] || echo "seleto-config: sign-in failed, the ranking will show an error" >&2
  if [ -n "$TOKEN" ] && [ -z "$VACANCY" ]; then
    VACANCY=$(wget -qO- --header="Authorization: Bearer $TOKEN" "$INTERNAL_URL/vacancies" 2>/dev/null |
      jq -r '(if type == "array" then . else (.data // .items // []) end)[0].id // empty' || true)
  fi
fi

FIXTURES="${SELETO_USE_FIXTURES:-}"
if [ -z "$FIXTURES" ]; then
  if [ -z "$API_URL" ]; then FIXTURES=true; else FIXTURES=false; fi
fi

jq -n \
  --arg apiUrl "${API_URL:-http://localhost:3000/api/v1}" \
  --arg token "$TOKEN" \
  --arg vacancy "$VACANCY" \
  --arg socketUrl "$SOCKET_URL" \
  --argjson fixtures "$FIXTURES" \
  '{apiUrl:$apiUrl, token:$token, useFixtures:$fixtures} + (if $vacancy == "" then {} else {demoVacancyId:$vacancy} end)
   + (if $socketUrl == "" then {} else {notificationsSocketUrl:$socketUrl} end)
   | "window.__SELETO_CONFIG__ = " + tojson + ";"' -r > "$CONFIG"
