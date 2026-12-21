#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib.sh
source "$SCRIPT_DIR/lib.sh"

ensure_dirs
load_state
load_pids

stop_pid() {
  local pid=$1
  local name=$2
  if [ -n "$pid" ] && pid_alive "$pid"; then
    kill "$pid" 2>/dev/null || true
    local i
    for i in $(seq 1 20); do
      pid_alive "$pid" || break
      sleep 0.2
    done
    if pid_alive "$pid"; then
      kill -9 "$pid" 2>/dev/null || true
    fi
    log "encerrou $name (pid $pid)"
  fi
}

stop_pid "${API_PID:-}" "api"
stop_pid "${WORKER_PID:-}" "worker"
stop_pid "${WEB_PID:-}" "web"

# Mata órfãos da cópia que ainda escutem as portas salvas
if [ -n "${API_PORT:-}" ] && command -v lsof >/dev/null 2>&1; then
  lsof -tiTCP:"$API_PORT" -sTCP:LISTEN 2>/dev/null | xargs -r kill 2>/dev/null || true
fi
if [ -n "${WEB_PORT:-}" ] && command -v lsof >/dev/null 2>&1; then
  lsof -tiTCP:"$WEB_PORT" -sTCP:LISTEN 2>/dev/null | xargs -r kill 2>/dev/null || true
fi

rm -f "$PIDS_FILE" "$STATE_DIR/api.pid" "$STATE_DIR/worker.pid" "$STATE_DIR/web.pid"
log "cópia derrubada (Postgres compartilhado permanece)"
