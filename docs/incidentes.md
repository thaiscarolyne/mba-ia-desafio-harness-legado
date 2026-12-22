# Incidentes

Erros reais encontrados durante a implementação do harness. Cada entrada diz o que aconteceu, a mudança que impede a repetição e o commit que a contém. Os hashes podem ser conferidos com `git show --stat <hash>`.

## 1. `npm ci` da raiz falhava em um clone limpo

**O que aconteceu.** O `package.json` da raiz foi criado para as ferramentas dos gates (TypeScript, ESLint, Knip e Madge), e o `scripts/up.sh` passou a rodar `npm ci` na raiz para instalá-las. Em um clone limpo o comando falhava com `npm error code EUSAGE`: não havia `package-lock.json` da raiz, então o `npm ci` se recusava a instalar. O erro só aparecia fora da árvore de desenvolvimento, onde o lockfile não tinha sido gerado.

**Mudança no harness.** O `package-lock.json` da raiz foi versionado e o `install_deps` do `up.sh` passou a checar explicitamente a existência do lockfile antes do `npm ci`, falhando com uma mensagem clara se ele sumir. Um clone limpo agora instala as ferramentas dos gates de forma determinística, sem trocar `npm ci` por `npm install`.

**Commit:** `c22796f` (`fix: versiona lockfile da raiz usado pelo npm ci`).

## 2. Hash da worktree vazio no macOS

**O que aconteceu.** O `worktree_hash` do `scripts/lib.sh` usava `printf ... | sha256sum | cut ... || printf ... | shasum ...`. Em uma máquina sem `sha256sum` (macOS), o primeiro comando não existe, mas o `cut` do fim do pipe terminava com sucesso; o fallback para `shasum` nunca rodava e a função devolvia string vazia. O banco virava `balcao_` nas duas cópias, exatamente o compartilhamento que o harness precisa evitar. O erro foi reproduzido escondendo o `sha256sum`: `hash=[]`.

**Mudança no harness.** O `worktree_hash` agora verifica a presença de `sha256sum` e de `shasum`, valida que o resultado não ficou vazio e, se necessário, usa o `node:crypto` (lendo o path pela entrada padrão, para não depender da conversão de argumentos do Windows). O resultado continua sendo 8 caracteres hex do path da worktree.

**Commit:** `6082a50` (`fix: hash de worktree portatil sem sha256sum`).

## 3. `down.sh` deixava o processo Node órfão

**O que aconteceu.** A primeira versão subia a API com `nohup npm run start` e guardava o PID do `npm`. O `npm` cria um processo filho (`tsx`/`node`); ao derrubar a cópia, o `down.sh` matava só o PID do wrapper e o Node continuava escutando a porta. O problema foi reproduzido: depois de matar o PID do `npm`, a API ainda respondia (HTTP 503 sem banco) na porta 4011. O Vite via `npx` tinha o mesmo risco, e o fallback por porta podia matar um processo de outra cópia que tivesse reutilizado a porta.

**Mudança no harness.** O `up.sh` passou a iniciar `node --import tsx` e `node node_modules/vite/bin/vite.js` diretamente, gravando os PIDs reais. O `stop_pid` do `lib.sh` encerra o processo e os filhos conhecidos (com timeout e `SIGKILL` se preciso), e o `down.sh` não usa mais `lsof` por porta. Assim a cópia derrubada não deixa órfão nem atinge outra worktree.

**Commit:** `9b5b069` (`fix: usa node direto e encerra processos no down`).

## 4. Fallback de porta invertido sem `ss`/`lsof`

**O que aconteceu.** No teste integrado num ambiente sem `ss` nem `lsof`, o `port_in_use` caiu no fallback com Node. O script saía com 0 quando conseguia escutar na porta (porta livre), mas a função tratava 0 como "em uso"; o resultado foi `nenhuma porta livre a partir de 5432` já na primeira subida, mesmo com as portas livres.

**Mudança no harness.** O fallback passou a inverter o código de saída para a convenção da função: 0 significa porta ocupada e 1 significa porta livre. O caminho com `ss` e `lsof` não mudou.

**Commit:** `d957ae5` (`fix: corrige deteccao de porta no fallback sem ss/lsof`).

## 5. Segunda worktree reutilizou portas ocupadas no Windows

**O que aconteceu.** Depois de corrigir o fallback, o teste de bind em `127.0.0.1` dava sucesso no Windows mesmo com outra cópia escutando em `0.0.0.0`/`::` ou `::1`. A segunda worktree recebeu as mesmas portas 4000 e 5173; a API e o Vite morreram com `EADDRINUSE`, mas o `up.sh` ainda encontrou respostas da primeira cópia e terminou com sucesso. O banco já era separado, mas as portas do front e da API colidiam.

**Mudança no harness.** O fallback do `port_in_use` passou a testar conexão em `127.0.0.1` e `::1`; qualquer conexão aceita significa porta em uso. Assim a segunda worktree escolhe 4001 e 5174, e a detecção funciona também sem `ss`/`lsof`.

**Commit:** `9b0bdb5` (`fix: detecta porta ocupada por conexao no fallback`).

## 6. `prisma generate` na segunda subida falhava com processos vivos

**O que aconteceu.** Rodar o `up.sh` de novo sem `down.sh` executava `prisma generate` antes de checar se a cópia já estava saudável. No Windows, o cliente Prisma carregado pela API e pelo worker mantinha a DLL do query engine aberta e a renomeação falhava com `EPERM`, derrubando a segunda subida. Em Linux/macOS a troca passa, mas regenerar sem necessidade também não ajuda a idempotência.

**Mudança no harness.** O `migrate_and_seed` recebeu um parâmetro: a geração do Prisma só roda quando os processos serão iniciados (ou reiniciados). Se a cópia já está saudável, o `up.sh` apenas reaplica migrate/seed e sai com os mesmos endereços; se há processo morto, encerra os restantes antes de gerar e subir.

**Commit:** `0fafbd3` (`fix: nao regenera Prisma Client com processos vivos`).

## 7. Anexos com caminho POSIX no Windows falhavam no download

**O que aconteceu.** No Git Bash, `UPLOAD_DIR` era gravado no `.env` como `/tmp/...`. O Node do Windows interpretava como `C:\tmp\...` ao salvar, mas o `res.sendFile` do download recebia um caminho sem letra de unidade e respondia 500 (`path must be absolute or specify root to res.sendFile`). O upload parecia funcionar, porém o arquivo ficava fora da pasta informada e não podia ser baixado.

**Mudança no harness.** O `scripts/lib.sh` converte `UPLOADS_DIR` com `cygpath -m` quando `cygpath` existe; em Linux/macOS o valor continua o caminho absoluto normal da worktree. Upload, listagem, download e a pasta impressa passam a apontar para o mesmo lugar.

**Commit:** `8ce8fcb` (`fix: converte pasta de anexos para caminho nativo no Windows`).
