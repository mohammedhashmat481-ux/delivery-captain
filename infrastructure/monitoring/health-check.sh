#!/bin/sh
set -eu

# Lightweight DeliveryCaptain Production Health Check Script (Phase 13)
# Safe read-only probe suitable for cron/systemd timers or uptime monitors.
# Does NOT print secrets or sensitive payloads.

API_BASE="${DC_MONITOR_API_BASE:-http://127.0.0.1:5100/api/dc/v1}"

LIVE_CODE="$(curl -s -o /dev/null -w "%{http_code}" --max-time 5 "${API_BASE}/health/live" || echo "000")"
READY_CODE="$(curl -s -o /dev/null -w "%{http_code}" --max-time 5 "${API_BASE}/health/ready" || echo "000")"
STARTUP_CODE="$(curl -s -o /dev/null -w "%{http_code}" --max-time 5 "${API_BASE}/health/startup" || echo "000")"

echo "$(date -u +%Y-%m-%dT%H:%M:%SZ) live=${LIVE_CODE} startup=${STARTUP_CODE} ready=${READY_CODE}"

if [ "$LIVE_CODE" != "200" ] || [ "$STARTUP_CODE" != "200" ] || [ "$READY_CODE" != "200" ]; then
  exit 1
fi
