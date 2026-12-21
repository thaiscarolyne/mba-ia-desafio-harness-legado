#!/usr/bin/env bash
# Roda todas as verificacoes (G1-G12), junta as violacoes e imprime uma linha por violacao.
# Nao usa --fix nem modifica o repositorio.
set +e
set -u

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
cd "$ROOT" || exit 2

node "$SCRIPT_DIR/gates.mjs"
exit $?
