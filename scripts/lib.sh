#!/usr/bin/env bash
# Funções compartilhadas pelos scripts de ambiente.

set -u

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
STATE_DIR="$ROOT/.balcao"
STATE_FILE="$STATE_DIR/state.env"
PIDS_FILE="$STATE_DIR/pids"
UPLOADS_DIR="$STATE_DIR/uploads"
if command -v cygpath >/dev/null 2>&1; then
  UPLOADS_DIR="$(cygpath -m "$UPLOADS_DIR")"
fi
COMPOSE_PROJECT="balcao-pg"
COMPOSE_FILE="$ROOT/docker-compose.yml"

log() { printf '%s\n' "$*"; }
die() { printf 'erro: %s\n' "$*" >&2; exit 1; }

ensure_dirs() {
  mkdir -p "$STATE_DIR" "$UPLOADS_DIR"
}

worktree_hash() {
  local hash=""
  if command -v sha256sum >/dev/null 2>&1; then
    hash=$(printf '%s' "$ROOT" | sha256sum 2>/dev/null | cut -c1-8 || true)
  fi
  if [ -z "$hash" ] && command -v shasum >/dev/null 2>&1; then
    hash=$(printf '%s' "$ROOT" | shasum -a 256 2>/dev/null | cut -c1-8 || true)
  fi
  if [ -z "$hash" ]; then
    hash=$(printf '%s' "$ROOT" | node -e "const c = require('node:crypto'); let s = ''; process.stdin.on('data', (d) => { s += d }); process.stdin.on('end', () => { process.stdout.write(c.createHash('sha256').update(s).digest('hex').slice(0, 8)) })")
  fi
  printf '%s' "$hash"
}

port_in_use() {
  local port=$1
  if command -v ss >/dev/null 2>&1; then
    ss -ltn 2>/dev/null | awk '{print $4}' | grep -Eq ":${port}$"
    return $?
  fi
  if command -v lsof >/dev/null 2>&1; then
    lsof -iTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1
    return $?
  fi
  # Fallback: conexão em IPv4 e IPv6; qualquer sucesso indica porta em uso
  node -e '
const net = require("net")
const port = Number(process.argv[1])
let pending = 2
let done = false
function finish(code) {
  if (done) return
  done = true
  process.exit(code)
}
for (const host of ["127.0.0.1", "::1"]) {
  const socket = net.connect({ port, host })
  const timer = setTimeout(() => {
    socket.destroy()
    if (--pending === 0) finish(1)
  }, 500)
  socket.once("connect", () => {
    clearTimeout(timer)
    socket.destroy()
    finish(0)
  })
  socket.once("error", () => {
    clearTimeout(timer)
    if (--pending === 0) finish(1)
  })
}
' "$port" >/dev/null 2>&1
  return $?
}

find_free_port() {
  local start=$1
  local port=$start
  while port_in_use "$port"; do
    port=$((port + 1))
    if [ "$port" -gt $((start + 200)) ]; then
      die "nenhuma porta livre a partir de $start"
    fi
  done
  printf '%s' "$port"
}

pid_alive() {
  local pid=$1
  [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null
}

stop_pid() {
  local pid=$1
  local name=$2
  local child children=""
  local i
  if ! pid_alive "$pid"; then
    return 0
  fi
  if command -v pgrep >/dev/null 2>&1; then
    children=$(pgrep -P "$pid" 2>/dev/null || true)
  fi
  kill "$pid" 2>/dev/null || true
  for child in $children; do
    kill "$child" 2>/dev/null || true
  done
  for i in $(seq 1 25); do
    pid_alive "$pid" || break
    sleep 0.2
  done
  if pid_alive "$pid"; then
    kill -9 "$pid" 2>/dev/null || true
  fi
  for child in $children; do
    if pid_alive "$child"; then
      kill -9 "$child" 2>/dev/null || true
    fi
  done
  log "encerrou $name (pid $pid)"
}

http_ok() {
  local url=$1
  curl -sf "$url" >/dev/null 2>&1
}

write_state() {
  cat > "$STATE_FILE" <<EOF
API_PORT=$API_PORT
WEB_PORT=$WEB_PORT
DB_PORT=$DB_PORT
DB_NAME=$DB_NAME
DATABASE_URL=$DATABASE_URL
UPLOAD_DIR=$UPLOADS_DIR
API_URL=http://localhost:$API_PORT
WEB_URL=http://localhost:$WEB_PORT
EOF
}

load_state() {
  if [ -f "$STATE_FILE" ]; then
    # shellcheck disable=SC1090
    set -a
    # shellcheck disable=SC1091
    . "$STATE_FILE"
    set +a
  fi
}

save_pids() {
  cat > "$PIDS_FILE" <<EOF
API_PID=$API_PID
WORKER_PID=$WORKER_PID
WEB_PID=$WEB_PID
EOF
}

load_pids() {
  API_PID=""
  WORKER_PID=""
  WEB_PID=""
  if [ -f "$PIDS_FILE" ]; then
    # shellcheck disable=SC1090
    set -a
    # shellcheck disable=SC1091
    . "$PIDS_FILE"
    set +a
  fi
}

print_addresses() {
  log "API: http://localhost:$API_PORT"
  log "Front: http://localhost:$WEB_PORT"
  log "Banco: $DB_NAME ($DATABASE_URL)"
  log "Anexos: $UPLOADS_DIR"
}
