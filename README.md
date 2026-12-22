# Balcão

Central de chamados: clientes abrem chamados, um worker faz a triagem com IA em segundo plano, atendentes respondem e o admin acompanha as estatísticas. A stack é Express + Prisma + Postgres na API, React + Vite no front e um worker separado.

## Como rodar

Pré-requisitos: Linux, macOS ou WSL; Node.js 22 ou superior; Docker com `docker compose`; Git e Bash. A máquina do avaliador só precisa disso.

Na raiz do repositório, um comando sobe tudo a partir de um clone limpo:

```bash
bash scripts/up.sh
```

A subida:

- confere Node 22+, Docker e `docker compose`;
- instala as dependências com `npm ci` em `api/`, `web/` e na raiz quando `node_modules` ainda não existe (o lockfile é respeitado; não usa `npm install`);
- sobe um único Postgres compartilhado no projeto Compose `balcao-pg`, em uma porta livre a partir de 5432; se o container já estiver saudável, reutiliza;
- cria o banco `balcao_<hash de 8 hex do path da worktree>` se ele não existir;
- escolhe portas livres para a API a partir de 4000 e para o front a partir de 5173 (usa `ss`/`lsof` quando existem; sem eles, testa conexões em `127.0.0.1` e `::1`);
- grava `api/.env` e `web/.env` (ignorados pelo Git) com o banco, as portas desta cópia, `WEB_ORIGIN` e `VITE_API_URL`, `AI_MODE=fake`, `JWT_SECRET=dev-secret` e `UPLOAD_DIR=<worktree>/.balcao/uploads`; os arquivos só são reescritos se o conteúdo mudar; em Git Bash no Windows o caminho de anexos é convertido para formato nativo com `cygpath`;
- roda `prisma generate` quando os processos vão ser iniciados ou reiniciados, e sempre roda `prisma migrate deploy` e a seed idempotente;
- sobe API, worker (processo separado) e Vite com `--port` e `--strictPort`, guarda os PIDs em `.balcao/` e espera API e front responderem;
- ativa o hook de commit com `git config core.hooksPath .githooks`;
- imprime os endereços com rótulos estáveis:

```text
API: http://localhost:<porta da API>
Front: http://localhost:<porta do front>
Banco: balcao_<hash> (postgresql://...)
Anexos: /caminho/absoluto/da/worktree/.balcao/uploads
```

Abra o endereço de `Front:` e entre com uma conta da seed. Rodar `bash scripts/up.sh` de novo, sem derrubar, é seguro: se os processos ainda respondem, ele não sobe outros nem regenera o Prisma Client; reaplica migrate/seed, preserva `.env` sem alterações e imprime os mesmos endereços. Se algum processo morreu, encerra os restantes, regenera o client, reaplica migrate/seed e sobe de novo nas portas da cópia.

Para rodar duas cópias ao mesmo tempo:

```bash
git worktree add ../balcao-b
cd ../balcao-b
bash scripts/up.sh
```

Cada cópia recebe portas, banco, pasta de anexos e worker próprios. O front de cada uma usa a API da própria cópia. Logs ficam em `.balcao/logs/`.

Para derrubar só a cópia atual:

```bash
bash scripts/down.sh
```

O Postgres compartilhado continua no ar para a outra cópia. Anexos e estado ficam em `.balcao/` e não entram no Git.

### Testes

Testes unitários da API (não precisam de banco):

```bash
npm test --prefix api
```

Caixa-preta, com API e worker no ar (o endereço vem da subida):

```bash
cd blackbox
npm ci
API_URL=<API da cópia> npm test
```

A suíte caixa-preta do repositório base é o contrato da API. A IA fake é o padrão e não precisa de chave; para usar OpenAI seria `AI_MODE=openai` e `OPENAI_API_KEY`, mas nenhum critério de entrega depende disso.

O processo atual foi validado com Docker em clone limpo, segunda subida sem duplicar a seed, duas worktrees simultâneas com login pelo front, triagem fake, anexo isolado por cópia, caixa-preta oficial contra as duas APIs e `down.sh` isolado seguido de nova subida.

## Contas da seed

| Papel | E-mail | Senha |
|---|---|---|
| admin | `admin@balcao.dev` | `Admin@123` |
| atendente | `agente@balcao.dev` | `Agente@123` |
| cliente | `cliente@balcao.dev` | `Cliente@123` |

A seed usa `upsert` por e-mail e só cria chamados de exemplo se o título ainda não existir. Rodar a subida várias vezes não duplica contas nem chamados.

## Gates

O comando único é:

```bash
bash scripts/gates.sh
```

Ele roda todas as verificações antes de sair, imprime uma linha por violação no formato `G<id> <arquivo>` (na dependência sem uso, `G10 <arquivo> <pacote>`) e retorna código diferente de zero se qualquer regra falhar. Não usa `--fix` e não altera o repositório. Sem violações, imprime `gates: ok`.

| ID | Regra | Ferramenta |
|---|---|---|
| G1 | Zero erro de tipo em `api/` e `web/` | `tsc --noEmit` |
| G2 | Lint sem erro nem warning; variável/import sem uso e `any` explícito em erro | ESLint + typescript-eslint |
| G3 | Testes unitários de `api/src/**/*.test.ts` passam | Vitest |
| G4 | `api/src/http/` não importa `@prisma/client` nem `api/src/repositories/` | AST do TypeScript |
| G5 | `process.env` só em `api/src/config/`; `import.meta.env` só em `web/src/config/` | AST do TypeScript |
| G6 | `api/src/services/` não importa `express`, `multer` nem `api/src/http/` | AST do TypeScript |
| G7 | `openai` só em `api/src/integrations/` | AST do TypeScript |
| G8 | `web/` não importa arquivos de `api/` | AST do TypeScript |
| G9 | Nenhum ciclo em `api/src/` nem em `web/src/` | Madge |
| G10 | Nenhum arquivo, export, tipo ou dependência sem uso | Knip |
| G11 | `@prisma/client` só em `api/src/repositories/` | AST do TypeScript |
| G12 | Sem literais de instância em `api/src/` e `web/src/` | AST do TypeScript |

As regras G4–G8, G11 e G12 usam a API do TypeScript e cobrem `import`, `import type`, `export ... from`, `import()`, `require` e `import = require`; import só de tipo conta. As exceções são apenas as que definem a regra (G5 em `api/src/config/` e `web/src/config/`; G11 em `api/src/repositories/`). Não há supressão (`eslint-disable`, `@ts-ignore`, `@ts-expect-error`, `@ts-nocheck`) nem exclusão de `api/src/` ou `web/src/` nas configurações.

Detalhes de implementação: `scripts/gates.mjs`, `eslint.config.mjs` e `knip.json`. A explicação de cada regra e das allowlists está em [docs/gates.md](docs/gates.md).

### Regras próprias e exemplos

**G11 — Prisma só no repositório.** Em `api/src`, `@prisma/client` só pode ser importado em `api/src/repositories/`. O worker abre outro `PrismaClient`; deixar Prisma em serviços ou rotas espalha a fronteira de dados e quebra o isolamento das cópias.

```bash
cp exemplos/G11/api/src/services/consulta-direta-prisma.ts.modelo api/src/services/consulta-direta-prisma.ts
bash scripts/gates.sh
# falha com: G11 api/src/services/consulta-direta-prisma.ts
rm api/src/services/consulta-direta-prisma.ts
```

**G12 — endereço não fica no código.** `localhost:4000`, `localhost:5173`, `/tmp/balcao` e `5432` em string não podem aparecer em `api/src/` nem em `web/src/`; portas, banco e anexos vêm do `.env` gerado por cópia.

```bash
cp exemplos/G12/api/src/services/endereco-fixo.ts.modelo api/src/services/endereco-fixo.ts
bash scripts/gates.sh
# falha com: G12 api/src/services/endereco-fixo.ts
rm api/src/services/endereco-fixo.ts
```

Os exemplos ficam fora de `api/src/` e `web/src/` como `.modelo`; são copiados só no teste. Aplicar os dois ao mesmo tempo também deve falhar em G11 e G12.

### Kit e hook

```bash
bash kit-gates/verificar.sh . "bash scripts/gates.sh"
```

O kit exige árvore limpa, roda a linha de base e planta uma violação de cada vez. Depois de mudar configuração de gate, rode o kit de novo.

O `.githooks/pre-commit` chama `bash scripts/gates.sh`; ele nomeia tipo (`tsc` / G1) e lint (`eslint` / G2) e bloqueia o commit se qualquer gate falhar. O `up.sh` ativa o hook, então num clone novo não há passo extra.

## Decisões

- **Isolamento por worktree.** Um único Postgres no projeto Compose `balcao-pg` serve todas as cópias; cada uma tem banco `balcao_<hash8>`, porta de API livre a partir de 4000, porta de front livre a partir de 5173, `UPLOAD_DIR` em `<worktree>/.balcao/uploads` e worker próprio. O hash vem do path da worktree; o front recebe `VITE_API_URL` da própria cópia e a API usa `WEB_ORIGIN` no CORS. A detecção de porta usa `ss`/`lsof` quando disponíveis e, sem eles, testa conexão em `127.0.0.1` e `::1`; `api/.env` e `web/.env` só são reescritos quando o conteúdo muda e o caminho de anexos é convertido com `cygpath` em Git Bash no Windows. A segunda subida reutiliza o container e os processos vivos, e o `down.sh` mata apenas os PIDs desta cópia.
- **Processos.** API e worker rodam como `node --import tsx`, e o Vite como `node node_modules/vite/bin/vite.js`; os PIDs guardados são os processos reais, não wrappers `npm`/`npx` que deixariam filhos órfãos. O worker continua separado da API. O `prisma generate` só roda quando os processos serão iniciados ou reiniciados; se a cópia já está saudável, a segunda subida apenas reaplica migrate/seed.
- **Refatoração.** A composição saiu de `api/src/http/` para `api/src/composition.ts`. Rotas só chamam serviços; serviços não conhecem Express/multer/HTTP; repositórios são a única fronteira de Prisma; health e stats ganharam serviço/repositório. `HttpError` foi para `api/src/domain/`, a configuração para `api/src/config/env.ts`, e o front centralizou `import.meta.env` em `web/src/config/env.ts` e copiou os tipos para `web/src/domain/ticket.ts`. `formatTicketRef` foi para o domínio, quebrando o ciclo entre ticket e notification. Foram removidos `any` explícito, `lodash`, `legacy-sla.ts` e exports sem uso; a seed passou a usar `upsert` e a checar títulos.
- **Documentação para agentes.** O antigo `CLAUDE.md`, que citava comandos e caminhos inexistentes e fixava portas, virou um ponteiro para o `AGENTS.md`. O `AGENTS.md` é um índice curto (≤60 linhas) com comandos reais, contas, regras de camada e links. O README é a visão humana; `docs/gates.md` concentra o detalhe das regras e `docs/incidentes.md` registra os erros e as correções do harness.

## Incidentes

O registro de erros reais, com o que mudou no harness e o hash do commit de correção, está em [docs/incidentes.md](docs/incidentes.md).
