# AGENTS.md

Índice para agentes. O detalhe fica em [README.md](README.md), [docs/gates.md](docs/gates.md) e [docs/incidentes.md](docs/incidentes.md).

## Subir, derrubar e verificar

- `bash scripts/up.sh` sobe API, worker e front, migra o banco e roda a seed. No fim imprime `API:`, `Front:`, `Banco:` e `Anexos:`.
- Rodar o mesmo `up.sh` de novo, sem `down.sh`, é seguro: reutiliza os processos vivos e reaplica migrate/seed.
- `bash scripts/down.sh` derruba só API, worker e front desta cópia; o Postgres compartilhado permanece.
- `bash scripts/gates.sh` roda G1–G12, imprime uma linha `G<id> <arquivo>` por violação e sai diferente de zero se houver alguma.
- `bash kit-gates/verificar.sh . "bash scripts/gates.sh"` testa os gates com violações plantadas (exige `git status` limpo).
- O `up.sh` ativa `.githooks/pre-commit` com `git config core.hooksPath .githooks`; o hook roda tsc/G1, eslint/G2 e os demais gates.

## Contas da seed

| Papel | E-mail | Senha |
|---|---|---|
| admin | `admin@balcao.dev` | `Admin@123` |
| atendente | `agente@balcao.dev` | `Agente@123` |
| cliente | `cliente@balcao.dev` | `Cliente@123` |

## Regras de camada

- `api/src/http/` não importa `@prisma/client` nem `api/src/repositories/`.
- `api/src/services/` não importa `express`, `multer` nem `api/src/http/` (inclusive tipo).
- `process.env` só em `api/src/config/`; `import.meta.env` só em `web/src/config/`.
- `web/` não importa arquivos de `api/` (inclusive tipo).
- `@prisma/client` só em `api/src/repositories/`.
- `localhost:4000`, `localhost:5173`, `/tmp/balcao` e `5432` em string não ficam em `api/src/` nem `web/src/`; os endereços vêm dos arquivos de ambiente gerados pelo `up.sh`.
- O worker é processo separado da API.

## Onde está o detalhe

- [README.md](README.md): como rodar, contas, gates e decisões.
- [docs/gates.md](docs/gates.md): ferramenta, escopo, allowlists e como aplicar os exemplos G11/G12.
- [docs/incidentes.md](docs/incidentes.md): erros reais e commits de correção do harness.
- `exemplos/G11/` e `exemplos/G12/`: violações versionadas em arquivos `.modelo`.
