#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib.sh
source "$SCRIPT_DIR/lib.sh"

ensure_dirs
load_state
load_pids

stop_pid "${API_PID:-}" "api"
stop_pid "${WORKER_PID:-}" "worker"
stop_pid "${WEB_PID:-}" "web"

rm -f "$PIDS_FILE" "$STATE_DIR/api.pid" "$STATE_DIR/worker.pid" "$STATE_DIR/web.pid"
log "cópia derrubada (Postgres compartilhado permanece)"
