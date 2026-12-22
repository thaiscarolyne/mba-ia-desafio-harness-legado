# Gates

O comando único é `bash scripts/gates.sh`, a partir da raiz. Ele roda todas as verificações, mesmo quando uma falha, e imprime uma linha por violação no formato `G<id> <arquivo>` (na dependência sem uso: `G10 <arquivo> <pacote>`). Sai com código 1 se houver qualquer violação e imprime `gates: ok` quando está limpo. Nenhum gate usa `--fix` nem altera o repositório.

A orquestração fica em `scripts/gates.mjs` (Node ESM). As ferramentas de desenvolvimento estão nas `devDependencies` da raiz e são instaladas pelo `npm ci` da raiz. O `scripts/gates.sh` só chama o orquestrador.

## Regras

| ID | Regra | Ferramenta |
|---|---|---|
| G1 | Zero erro de tipo em `api/` e `web/` | `tsc --noEmit --pretty false` |
| G2 | Lint sem erro nem warning; variável/import sem uso e `any` explícito são erro | ESLint flat config (`eslint.config.mjs`) |
| G3 | Testes unitários de `api/src/**/*.test.ts` passam | Vitest |
| G4 | `api/src/http/` não importa `@prisma/client` nem `api/src/repositories/` | AST do TypeScript |
| G5 | `process.env` só em `api/src/config/`; `import.meta.env` só em `web/src/config/` | AST do TypeScript |
| G6 | `api/src/services/` não importa `express`, `multer` nem `api/src/http/` | AST do TypeScript |
| G7 | `openai` só em `api/src/integrations/` | AST do TypeScript |
| G8 | `web/` não importa arquivos de `api/` | AST do TypeScript |
| G9 | Nenhum ciclo em `api/src/` nem em `web/src/` | Madge (`--circular --extensions ts,tsx`) |
| G10 | Nenhum arquivo, export, tipo ou dependência sem uso em `api/` e `web/` | Knip (`knip.json`) |
| G11 | `@prisma/client` só em `api/src/repositories/` | AST do TypeScript |
| G12 | Sem literais de instância em `api/src/` e `web/src/` | AST do TypeScript |

O AST cobre `import`, `import type`, `export ... from`, `import()`, `require` e `import = require`, além de imports de tipo em anotação. G4, G6, G8, G11 e G12 valem também para imports só de tipo.

As exceções são as que definem a regra: G5 permite `api/src/config/` e `web/src/config/`; G11 permite `api/src/repositories/`. Não há exclusão de arquivo em `api/src/` ou `web/src/` nas configurações de ESLint, Knip, tsc ou Madge. Não use `eslint-disable`, `@ts-ignore`, `@ts-expect-error` ou `@ts-nocheck`; o ESLint trata comentário de tipo proibido como erro e a busca do avaliador não pode achar nenhum.

O `eslint.config.mjs` mantém `@typescript-eslint/no-unused-vars` e `@typescript-eslint/no-explicit-any` em erro. `argsIgnorePattern: '^_'` permite parâmetros exigidos pela assinatura do Express; `no-namespace` com `allowDeclarations` permite a augmentação de `Request` em `api/src/http/types.ts`. Isso não afrouxa G2 para o restante do código.

## Regras próprias

### G11: Prisma só no repositório

`api/src` só pode importar `@prisma/client` dentro de `api/src/repositories/`. O worker abre outro `PrismaClient` e as rotas consultam o banco por serviços/repositórios; permitir Prisma em qualquer camada espalha a fronteira de dados e quebra a segunda cópia.

Exemplo versionado em `exemplos/G11/api/src/services/consulta-direta-prisma.ts.modelo`. Aplicar e desfazer:

```bash
cp exemplos/G11/api/src/services/consulta-direta-prisma.ts.modelo api/src/services/consulta-direta-prisma.ts
bash scripts/gates.sh
# deve listar G11 api/src/services/consulta-direta-prisma.ts (e G10 pelo arquivo sem uso)
rm api/src/services/consulta-direta-prisma.ts
```

### G12: endereços não ficam no código

`localhost:4000`, `localhost:5173`, `/tmp/balcao` e a porta `5432` em string não podem aparecer em `api/src/` nem em `web/src/`. Duas worktrees precisam de portas, banco e pasta de anexos diferentes; endereço fixo faz a segunda cópia colidir. O `up.sh` gera `api/.env` e `web/.env` por cópia.

Exemplo versionado em `exemplos/G12/api/src/services/endereco-fixo.ts.modelo`. Aplicar e desfazer:

```bash
cp exemplos/G12/api/src/services/endereco-fixo.ts.modelo api/src/services/endereco-fixo.ts
bash scripts/gates.sh
# deve listar G12 api/src/services/endereco-fixo.ts (e G10 pelo arquivo sem uso)
rm api/src/services/endereco-fixo.ts
```

## Kit e hook

`bash kit-gates/verificar.sh . "bash scripts/gates.sh"` exige árvore limpa e confere a linha de base e cada violação plantada. Depois de mexer em configuração de gate, rode o kit de novo.

O `.githooks/pre-commit` chama `bash scripts/gates.sh`; ele nomeia tipo (`tsc` / G1) e lint (`eslint` / G2) e bloqueia o commit se qualquer regra falhar. O `up.sh` ativa o hook com `git config core.hooksPath .githooks`.
