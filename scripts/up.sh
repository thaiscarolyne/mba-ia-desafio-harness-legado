#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib.sh
source "$SCRIPT_DIR/lib.sh"

need_cmd() {
  command -v "$1" >/dev/null 2>&1 || die "comando obrigatório ausente: $1"
}

check_prereqs() {
  need_cmd node
  need_cmd npm
  need_cmd docker
  need_cmd curl
  need_cmd git
  local major
  major=$(node -p "process.versions.node.split('.')[0]")
  if [ "$major" -lt 22 ]; then
    die "Node.js 22+ é obrigatório (encontrado $(node -v))"
  fi
  docker info >/dev/null 2>&1 || die "Docker não está rodando"
  docker compose version >/dev/null 2>&1 || die "docker compose não está disponível"
}

wait_postgres() {
  local i
  for i in $(seq 1 60); do
    if docker compose -p "$COMPOSE_PROJECT" -f "$COMPOSE_FILE" exec -T db pg_isready -U balcao >/dev/null 2>&1; then
      return 0
    fi
    sleep 1
  done
  die "Postgres não ficou pronto a tempo"
}

ensure_postgres() {
  local running
  running=$(docker ps --filter "label=com.docker.compose.project=${COMPOSE_PROJECT}" --filter "label=com.docker.compose.service=db" --format '{{.ID}}' | head -1 || true)
  if [ -n "$running" ]; then
    DB_PORT=$(docker port "$running" 5432/tcp 2>/dev/null | head -1 | sed 's/.*://')
    [ -n "$DB_PORT" ] || die "não foi possível descobrir a porta do Postgres"
    wait_postgres
    return 0
  fi

  if [ -f "$STATE_FILE" ]; then
    # shellcheck disable=SC1090
    set -a; . "$STATE_FILE"; set +a
  fi

  if [ -z "${DB_PORT:-}" ] || port_in_use "$DB_PORT"; then
    DB_PORT=$(find_free_port 5432)
  fi

  BALCAO_DB_PORT="$DB_PORT" docker compose -p "$COMPOSE_PROJECT" -f "$COMPOSE_FILE" up -d
  wait_postgres
}

ensure_database() {
  local exists
  exists=$(docker compose -p "$COMPOSE_PROJECT" -f "$COMPOSE_FILE" exec -T db \
    psql -U balcao -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname='${DB_NAME}'" | tr -d '[:space:]')
  if [ "$exists" != "1" ]; then
    docker compose -p "$COMPOSE_PROJECT" -f "$COMPOSE_FILE" exec -T db \
      psql -U balcao -d postgres -c "CREATE DATABASE \"${DB_NAME}\"" >/dev/null
  fi
}

write_env_files() {
  local api_env web_env
  api_env="DATABASE_URL=${DATABASE_URL}
JWT_SECRET=dev-secret
AI_MODE=fake
OPENAI_API_KEY=
UPLOAD_DIR=${UPLOADS_DIR}
PORT=${API_PORT}
TRIAGE_INTERVAL_MS=2000
WEB_ORIGIN=http://localhost:${WEB_PORT}"
  web_env="VITE_API_URL=http://localhost:${API_PORT}"

  if [ ! -f "$ROOT/api/.env" ] || [ "$(cat "$ROOT/api/.env")" != "$api_env" ]; then
    printf '%s\n' "$api_env" >"$ROOT/api/.env"
  fi
  if [ ! -f "$ROOT/web/.env" ] || [ "$(cat "$ROOT/web/.env")" != "$web_env" ]; then
    printf '%s\n' "$web_env" >"$ROOT/web/.env"
  fi
}

install_deps() {
  if [ ! -d "$ROOT/api/node_modules" ]; then
    (cd "$ROOT/api" && npm ci)
  fi
  if [ ! -d "$ROOT/web/node_modules" ]; then
    (cd "$ROOT/web" && npm ci)
  fi
  if [ -f "$ROOT/package.json" ] && [ ! -d "$ROOT/node_modules" ]; then
    [ -f "$ROOT/package-lock.json" ] || die "package-lock.json ausente na raiz: rode npm install na raiz"
    (cd "$ROOT" && npm ci)
  fi
}

migrate_and_seed() {
  local generate=$1
  (
    cd "$ROOT/api"
    if [ "$generate" = "1" ]; then
      npx --no-install prisma generate
    fi
    DATABASE_URL="$DATABASE_URL" npx --no-install prisma migrate deploy
    npm run seed
  )
}

services_healthy() {
  load_pids
  pid_alive "${API_PID:-}" && pid_alive "${WORKER_PID:-}" && pid_alive "${WEB_PID:-}" || return 1
  http_ok "http://localhost:${API_PORT}/api/health" || return 1
  http_ok "http://localhost:${WEB_PORT}/" || return 1
}

start_processes() {
  mkdir -p "$STATE_DIR/logs"
  (
    cd "$ROOT/api"
    nohup node --import tsx --env-file=.env src/main.ts >"$STATE_DIR/logs/api.log" 2>&1 &
    echo $! >"$STATE_DIR/api.pid"
    nohup node --import tsx --env-file=.env src/jobs/triage-worker.ts >"$STATE_DIR/logs/worker.log" 2>&1 &
    echo $! >"$STATE_DIR/worker.pid"
  )
  (
    cd "$ROOT/web"
    nohup node node_modules/vite/bin/vite.js --port "$WEB_PORT" --strictPort >"$STATE_DIR/logs/web.log" 2>&1 &
    echo $! >"$STATE_DIR/web.pid"
  )
  API_PID=$(cat "$STATE_DIR/api.pid")
  WORKER_PID=$(cat "$STATE_DIR/worker.pid")
  WEB_PID=$(cat "$STATE_DIR/web.pid")
  save_pids

  local i
  for i in $(seq 1 60); do
    if ! pid_alive "$API_PID" || ! pid_alive "$WORKER_PID" || ! pid_alive "$WEB_PID"; then
      break
    fi
    if http_ok "http://localhost:${API_PORT}/api/health" && http_ok "http://localhost:${WEB_PORT}/"; then
      return 0
    fi
    sleep 1
  done

  stop_pid "$API_PID" "api"
  stop_pid "$WORKER_PID" "worker"
  stop_pid "$WEB_PID" "web"
  die "serviços não subiram a tempo (veja $STATE_DIR/logs/api.log, worker.log e web.log)"
}

activate_hooks() {
  git -C "$ROOT" config core.hooksPath .githooks
  chmod +x "$ROOT/.githooks/pre-commit" 2>/dev/null || true
  chmod +x "$ROOT/scripts/"*.sh 2>/dev/null || true
}

main() {
  check_prereqs
  ensure_dirs
  activate_hooks

  local hash
  hash=$(worktree_hash)
  DB_NAME="balcao_${hash}"

  load_state
  load_pids

  ensure_postgres

  if [ -z "${API_PORT:-}" ]; then
    API_PORT=$(find_free_port 4000)
  elif ! pid_alive "${API_PID:-}" && port_in_use "$API_PORT"; then
    API_PORT=$(find_free_port 4000)
  fi

  if [ -z "${WEB_PORT:-}" ]; then
    WEB_PORT=$(find_free_port 5173)
  elif ! pid_alive "${WEB_PID:-}" && port_in_use "$WEB_PORT"; then
    WEB_PORT=$(find_free_port 5173)
  fi

  DATABASE_URL="postgresql://balcao:balcao@127.0.0.1:${DB_PORT}/${DB_NAME}"
  ensure_database
  write_env_files
  write_state
  install_deps

  if services_healthy; then
    migrate_and_seed 0
    log "Ambiente já estava no ar; migrate/seed reaplicados."
    print_addresses
    exit 0
  fi

  stop_pid "${API_PID:-}" "api"
  stop_pid "${WORKER_PID:-}" "worker"
  stop_pid "${WEB_PID:-}" "web"

  migrate_and_seed 1
  start_processes
  print_addresses
}

main "$@"
