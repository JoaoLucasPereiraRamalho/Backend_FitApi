# fittrack-api

API REST do **FitTrack Pro**: prescrição, execução e acompanhamento de treinos de força e hipertrofia.
Monólito modular com NestJS (Fastify), Prisma e PostgreSQL; o mesmo código sobe como `api` (HTTP) ou `worker` (jobs).

## Documentos de referência

| Documento                                    | Conteúdo                                                                             |
| -------------------------------------------- | ------------------------------------------------------------------------------------ |
| [`docs/API.md`](docs/API.md)                 | Endpoints, envelopes de resposta, formato de erro e catálogo de códigos              |
| [`docs/ESTRUTURA.md`](docs/ESTRUTURA.md)     | Pastas, módulos, camadas, matriz de dependências e ordem de implementação por sprint |
| [`docs/spikes/sync.md`](docs/spikes/sync.md) | Spike de sincronização offline: método, resultados e decisão pela fila própria       |

Mudanças de contrato ou de estrutura são feitas primeiro nesses documentos e depois no código.

## Requisitos

- Node.js 24.7 ou mais novo (`.nvmrc`); o hash de senha usa o Argon2id nativo (`crypto.argon2`)
- pnpm 10 (`corepack enable` instala a versão fixada em `package.json`)
- Docker com Compose v2 (PostgreSQL 17 e MinIO pelo `docker-compose.yml`)

## Ambiente local

### Primeira vez

```bash
corepack enable
pnpm install                    # também gera o cliente Prisma
cp .env.example .env
pnpm keys:generate >> .env         # chave do access token; apague a linha JWT_PRIVATE_KEY= vazia
pnpm keys:field >> .env            # chave dos dados de saúde; apague as duas linhas FIELD_ENCRYPTION_ vazias
pnpm dev                        # http://localhost:3000/v1/health
pnpm db:seed                    # em outro terminal, com a API no ar
```

Fora de produção, a documentação interativa fica em `http://localhost:3000/docs` (Swagger UI) e o contrato em `/docs-json`.

`pnpm dev` sobe o PostgreSQL e o MinIO do `docker-compose.yml` (esperando o banco ficar saudável), aplica as migrações pendentes com `prisma migrate deploy` e inicia a API com recarga automática. Nas próximas vezes, basta `pnpm dev`.

`GET /v1/health` responde `200` com `{ "data": { "status": "ok", ... } }`, ou `503` com `"status": "down"` se o banco não responder.

No Windows com WSL 2, ative a integração com a sua distribuição em Docker Desktop > Settings > Resources > WSL integration; sem ela, o comando `docker` não existe dentro do WSL.

### Serviços

| Serviço          | Endereço                | Acesso                         |
| ---------------- | ----------------------- | ------------------------------ |
| API              | `http://localhost:3000` | prefixo `/v1`                  |
| PostgreSQL       | `localhost:5432`        | `fittrack` / `fittrack`        |
| MinIO (S3)       | `http://localhost:9000` | `fittrack` / `fittrack-secret` |
| Console do MinIO | `http://localhost:9001` | `fittrack` / `fittrack-secret` |

Na primeira subida, o serviço `storage-init` cria os buckets `fittrack` (desenvolvimento) e `fittrack-test` (testes de integração).

Os dados ficam nos volumes `postgres-data` e `storage-data`. `pnpm env:down` para os contêineres e mantém os dados; `docker compose down -v` apaga os volumes para recomeçar do zero.

### Arquivos

Os bytes nunca passam pela API. O cliente pede `POST /v1/files/uploads` (finalidade, nome, tipo e tamanho), envia com `PUT` na URL assinada (válida por 15 minutos e presa ao tipo e ao tamanho declarados) e confirma com `POST /v1/files/{id}/complete`; a API confere no armazenamento o tamanho e o tipo real, pelos primeiros bytes, e só então o arquivo fica `READY`. Conteúdo recusado é apagado na hora. As variáveis `STORAGE_*` estão no `.env.example`; o `STORAGE_ENDPOINT` precisa ser alcançável pelos clientes, porque é ele que aparece nas URLs assinadas.

### Dados de saúde cifrados

Anamnese (saúde, estilo de vida e histórico de treino) é cifrada antes de gravar, com AES-256-GCM (`src/platform/crypto`), e decifrada na leitura; o id do aluno entra como dado autenticado, então o texto cifrado de um aluno não abre no registro de outro. Cada valor carrega o id da chave que o cifrou. Para trocar a chave: acrescente a nova em `FIELD_ENCRYPTION_KEYS`, aponte `FIELD_ENCRYPTION_ACTIVE_KEY` para ela e mantenha a antiga enquanto houver dado cifrado com ela. Conteúdo desses campos nunca vai para log.

### Worker e jobs

O worker (`pnpm dev:worker`) sobe o pg-boss, que guarda as filas no schema `pgboss` do mesmo PostgreSQL e o cria na primeira subida. Cada job periódico agenda pelo cron (UTC) e precisa ser idempotente, porque a entrega é pelo menos uma vez.

| Job                | Quando                  | O que faz                                                                                                                                           |
| ------------------ | ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `files-cleanup`    | A cada hora             | Remove do armazenamento e do banco os envios não confirmados após 24 h                                                                              |
| `outbox-dispatch`  | A cada minuto           | Entrega os eventos de domínio do outbox aos consumidores (ex.: ficha ativada → notificação "novo treino")                                           |
| `weekly-close`     | A cada hora (aos 5 min) | Fecha a semana de quem já passou de domingo para segunda no próprio fuso e registra o marco (`WeekClosed`)                                          |
| `streak-at-risk`   | A cada hora             | A partir das 18 h locais (fora do horário silencioso), avisa quem tem sequência ativa e está na última chance da semana; no máximo um aviso por dia |
| `workout-reminder` | A cada 15 min           | Lembrete de treino no horário e nos dias escolhidos pelo aluno (`/me/preferences`), no máximo um por dia                                            |

Filas sob demanda (chegam por evento ou comando, não pelo cron). Por chave, no máximo um job esperando e um rodando; falha tenta de novo com espera crescente e, esgotadas as tentativas, o job vai para a fila `<nome>-failed`.

| Fila                       | Quem pede                                                            | O que faz                                                         |
| -------------------------- | -------------------------------------------------------------------- | ----------------------------------------------------------------- |
| `gamification-recalculate` | Eventos `SessionFinished` e `SessionCorrected` (chave: o aluno)      | Recalcula dias, semanas, sequência e badges do aluno              |
| `late-sync-recalc`         | Evento `SessionLateSynced` (chave: o aluno)                          | Recalcula as semanas antigas e publica `GamificationUpdated`      |
| `gamification-backfill`    | `pnpm gamification:backfill [<alunoId>...]` (depois do `pnpm build`) | Recalcula do histórico todos os alunos (ou os ids), sem notificar |

Use o backfill no lançamento da gamificação e depois de mudar uma regra ou um parâmetro dela (`system_settings`). O comando só enfileira: o worker precisa estar no ar, e o andamento aparece no log dele.

Para adicionar um job:

1. No módulo dono da regra, crie `<nome>.job.ts` com uma classe `@Injectable()` que implementa `RecurringJob` (`src/platform/queue`): `name` (nome da fila, em kebab-case), `cron` e `run()`, que chama o service ou caso de uso. Use o `Clock` injetado e leia o estado do banco ao rodar.
2. Registre a classe nos `providers` e nos `exports` do módulo e exporte-a no `index.ts`.
3. Acrescente o módulo e a classe em `QueueModule.forWorker({ imports, jobs })`, no `src/worker.module.ts`.
4. Teste o `run()` com repositórios em memória; `test/http/worker.spec.ts` confere a lista de jobs do worker.

Fila sob demanda: a classe implementa `QueuedJob` (`name`, `retryLimit`, `retryDelaySeconds` e `run(data)`), entra em `queues` no `QueueModule.forWorker` e quem pede usa o `JOB_SENDER` com `singletonKey`.

### Banco de dados

| Script                          | O que faz                                                                            |
| ------------------------------- | ------------------------------------------------------------------------------------ |
| `pnpm db:migrate`               | Aplica as migrações pendentes, cria a próxima se o schema mudou e gera o cliente     |
| `pnpm db:migrate --name <nome>` | Cria a migração com o nome dado                                                      |
| `pnpm db:seed`                  | Grava os dados iniciais (idempotente: rodar de novo não duplica)                     |
| `pnpm db:reset`                 | Apaga a base local, reaplica todas as migrações e roda o seed (pede confirmação)     |
| `pnpm db:seed:demo`             | Cria a demonstração (treinadora, alunos e dez semanas de treinos); nunca em produção |

O seed (`prisma/seed/`) grava os grupamentos e equipamentos da biblioteca, o catálogo de badges e os parâmetros de negócio de `system_settings` (meta semanal, limiares do dia válido, janelas de edição e de recálculo, validade do convite, versão mínima do app). Catálogos e badges são definidos no código e atualizados a cada execução; parâmetros só são criados quando faltam, para não desfazer um ajuste feito na base. Os ~80 exercícios base vêm de `prisma/seed-data/exercises.json` (validado por `prisma/seed/exercises.ts`) e são atualizados pela chave estável `seedKey`: o seed corrige nome, catálogo, instruções, `badgeKey` e alternativas da base sem apagar os exercícios criados por treinadores nem a mídia enviada depois. O conteúdo técnico das instruções deve ser revisado por um profissional de educação física antes do uso real.

**Demonstração:** depois do `pnpm db:seed`, `pnpm db:seed:demo` cria a treinadora fictícia Carla Mendes com cinco alunos de perfis diferentes (o assíduo, a irregular, o que sumiu há três semanas, a novata e o de esforço alto recente), um convite pendente, dez semanas de treinos com carga progressiva, medidas e mensagens. A sequência, as semanas e os badges saem do recálculo da gamificação, como no worker. Entre no painel com `demo-treinadora@fittrack.demo` e no app com `demo-lucas@fittrack.demo` (senha `DEMO_PASSWORD`, padrão `Demo!2026fit`). O comando recusa `NODE_ENV=production` e recusa rodar de novo sobre uma demonstração existente; para recriar, use uma base nova (`pnpm db:reset`).

Todo instante é `timestamptz` e as chaves primárias são UUID v7 geradas pelo `IdGenerator`, nunca pelo banco; `test/architecture/prisma-schema.spec.ts` confere as duas regras. A conexão fixa a sessão em UTC (`src/platform/database/pg-adapter.ts`): o adapter do Prisma envia e lê instantes sem offset, e um servidor com outro fuso deslocaria todos os horários.

O Prisma não declara índices parciais nem restrições `CHECK`; quando uma regra precisa deles (como o único vínculo ativo por aluno, `links_one_active_per_student`), crie a migração com `pnpm db:migrate --create-only --name <nome>`, acrescente o SQL ao fim do `migration.sql` e aplique com `pnpm db:migrate`. Índices parciais e `CHECK` não são removidos nas migrações seguintes, mas um índice único comum que não está no schema é: declare-o no schema ou faça-o parcial. Para conferir, com a base migrada, o comando abaixo deve gerar uma migração vazia:

```bash
pnpm prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script
```

Cada regra em SQL tem teste em `test/integration/`.

Transações abrem só no caso de uso, por `UnitOfWork.run(tx => ...)`; os repositórios recebem o `tx`.

### Testes de integração

Rodam contra um PostgreSQL de verdade, com as migrações aplicadas, na base de `DATABASE_URL`. Use uma base separada da de desenvolvimento:

```bash
docker compose exec postgres createdb -U fittrack fittrack_test
export DATABASE_URL=postgresql://fittrack:fittrack@localhost:5432/fittrack_test?schema=public
pnpm prisma migrate deploy
pnpm test:integration
```

No CI, o job `integration` sobe um Postgres 17 como serviço e roda os mesmos passos.

### Web e mobile apontando para esta API

Os fronts escolhem a API por variável de ambiente; nenhum código muda entre local e homologação.

| Front                                | Variável              | API local                                | Homologação                |
| ------------------------------------ | --------------------- | ---------------------------------------- | -------------------------- |
| `fittrack-web`                       | `VITE_API_URL`        | `http://localhost:3000/v1`               | URL de homologação + `/v1` |
| `fittrack-mobile` (Android emulador) | `EXPO_PUBLIC_API_URL` | `http://10.0.2.2:3000/v1`                | URL de homologação + `/v1` |
| `fittrack-mobile` (aparelho)         | `EXPO_PUBLIC_API_URL` | `http://<IP da máquina na rede>:3000/v1` | URL de homologação + `/v1` |

A API escuta em `0.0.0.0`, então aparelhos na mesma rede alcançam a máquina de desenvolvimento pelo IP local.

## Homologação

A API roda no Render como serviço web Docker e o worker como background worker (`render.yaml`), os dois com a mesma imagem do `Dockerfile`. A imagem sobe a API ou o worker conforme `PROCESS_ROLE` (`api` ou `worker`), roda com usuário sem privilégio e define `NODE_ENV=production`.

### Fluxo de publicação

1. Merge na `master` dispara o CI.
2. Com o CI verde, o workflow `Deploy staging` aplica as migrações pendentes (`prisma migrate deploy`) no banco de homologação.
3. O workflow chama os deploy hooks do Render (API e worker) com o commit exato que passou no CI.
4. O workflow espera `GET /v1/health` responder `200` em homologação.

O auto-deploy do Render fica desligado para que nada seja publicado sem CI verde e migrações aplicadas.

Depois das migrações o workflow roda `pnpm db:seed`, que é idempotente: cria os parâmetros novos de `system_settings`, badges e exercícios base que faltam, sem alterar valores já ajustados nem o que os treinadores criaram.

### Release e contrato OpenAPI

O `openapi.json` é gerado do código (`pnpm openapi:generate`) e versionado; o CI falha se ele estiver desatualizado (`pnpm openapi:check`). Para publicar uma versão:

1. Atualize `version` no `package.json`, rode `pnpm openapi:generate` e faça o commit.
2. Crie e envie a tag com a mesma versão: `git tag v0.2.0 && git push origin v0.2.0`.
3. O workflow `Release` confere se a tag bate com o `package.json`, gera o contrato e anexa o `openapi.json` à release do GitHub (cria a release se ainda não existir).

Os fronts baixam o `openapi.json` da última release para gerar o cliente tipado.

### Configuração inicial (uma vez)

1. **Banco:** crie um PostgreSQL gerenciado e guarde a URL de conexão direta (sem pooler; o `prisma migrate` precisa dela). O Postgres gratuito do Render expira 30 dias após a criação; para homologação de longo prazo, use um plano pago ou um provedor com plano gratuito sem expiração.
2. **Render:** em New > Blueprint, conecte este repositório. O Render lê o `render.yaml` e pede as variáveis marcadas com `sync: false` em cada serviço (API e worker recebem os mesmos valores). Depois, copie a URL do deploy hook de cada serviço em Settings > Deploy Hook.
3. **GitHub:** em Settings > Environments, crie o ambiente `staging` com:

   | Tipo     | Nome                            | Valor                                                                         |
   | -------- | ------------------------------- | ----------------------------------------------------------------------------- |
   | Secret   | `STAGING_DATABASE_URL`          | URL de conexão direta do banco de homologação                                 |
   | Secret   | `RENDER_DEPLOY_HOOK_URL`        | URL do deploy hook da API no Render                                           |
   | Secret   | `RENDER_WORKER_DEPLOY_HOOK_URL` | URL do deploy hook do worker no Render                                        |
   | Variable | `STAGING_API_URL`               | URL pública da API com `/v1`, por exemplo `https://<serviço>.onrender.com/v1` |

O plano gratuito do Render hiberna o serviço após 15 minutos sem tráfego; a primeira requisição depois disso leva cerca de um minuto. O worker usa o plano `starter`, porque o Render não oferece workers no plano gratuito; sem ele, outbox, push, exportação, exclusão de conta e retenção não rodam na homologação.

## Produção

Ambiente separado da homologação, com API, worker e banco no Render (`render.production.yaml`) e publicação manual pelo workflow `Deploy production` (tag da release, aprovação no ambiente `production` do GitHub, migrações e `GET /v1/health/ready`). Montagem, alertas e reversão: [`docs/operations/production.md`](docs/operations/production.md).

### Rodar a imagem localmente

```bash
docker build -t fittrack-api .
docker run --rm -p 3000:3000 --env-file .env -e PROCESS_ROLE=api fittrack-api
docker run --rm --env-file .env -e PROCESS_ROLE=worker fittrack-api
```

Dentro do contêiner, `localhost` é o próprio contêiner: para usar o Postgres do `docker-compose.yml`, troque o host da `DATABASE_URL` por `host.docker.internal`.

## Variáveis de ambiente

Validadas no início do processo (`src/platform/config/env.schema.ts`): valor ausente ou inválido impede a API e o worker de subir, com a lista dos problemas. Os valores locais estão em `.env.example`.

| Variável                      | Obrigatória  | Padrão                              | Descrição                                                                                                 |
| ----------------------------- | ------------ | ----------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                | sim          | —                                   | URL do PostgreSQL (`postgresql://...`)                                                                    |
| `PORT`                        | não          | `3000`                              | Porta HTTP da API (1 a 65535)                                                                             |
| `TRUST_PROXY_HOPS`            | não          | `0`                                 | Proxies na frente da API (Render: `1`); define de onde sai o IP do cliente para o limite de taxa          |
| `NODE_ENV`                    | não          | `development`                       | `development`, `test` ou `production`                                                                     |
| `LOG_LEVEL`                   | não          | `info`                              | `fatal`, `error`, `warn`, `info`, `debug` ou `trace`                                                      |
| `PROCESS_ROLE`                | não          | `api`                               | `api` ou `worker`; cada `main` força o valor do seu processo                                              |
| `WEB_APP_URL`                 | não          | `http://localhost:5173`             | Painel web; base dos links de verificação de e-mail e de redefinição de senha                             |
| `JWT_PRIVATE_KEY`             | sim          | —                                   | Chave privada Ed25519 (PEM, aceita `\n` literal) que assina o access token; gere com `pnpm keys:generate` |
| `JWT_ISSUER` / `JWT_AUDIENCE` | não          | `fittrack-api` / `fittrack-clients` | `iss` e `aud` exigidos no access token                                                                    |
| `ACCESS_TOKEN_TTL_SECONDS`    | não          | `900`                               | Validade do access token (60 a 3600)                                                                      |
| `STORAGE_ENDPOINT`            | não          | — (S3 da AWS)                       | Endpoint S3-compatível (MinIO local: `http://localhost:9000`); aparece nas URLs assinadas                 |
| `STORAGE_REGION`              | não          | `us-east-1`                         | Região do bucket                                                                                          |
| `STORAGE_BUCKET`              | sim          | —                                   | Bucket dos arquivos enviados                                                                              |
| `STORAGE_ACCESS_KEY_ID`       | sim          | —                                   | Credencial do armazenamento                                                                               |
| `STORAGE_SECRET_ACCESS_KEY`   | sim          | —                                   | Segredo da credencial do armazenamento                                                                    |
| `STORAGE_FORCE_PATH_STYLE`    | não          | `true`                              | Bucket no caminho da URL (exigido pelo MinIO)                                                             |
| `PUSH_PROVIDER`               | não          | `log`                               | `expo` envia pelo serviço de push do Expo; `log` só registra (desenvolvimento e testes)                   |
| `EXPO_ACCESS_TOKEN`           | não          | —                                   | Token de acesso do Expo, só com a segurança reforçada de push ligada no painel                            |
| `MAIL_PROVIDER`               | não          | `log`                               | `resend` envia pela API do Resend; `log` só registra (desenvolvimento e testes)                           |
| `RESEND_API_KEY`              | com `resend` | —                                   | Chave da API do Resend                                                                                    |
| `MAIL_FROM`                   | com `resend` | —                                   | Remetente de um domínio verificado no Resend, ex.: `FitTrack Pro <nao-responda@fittrack.app>`             |
| `SUPPORT_EMAIL`               | não          | —                                   | Caixa do suporte que recebe o feedback do beta; sem ela o feedback só fica no banco                       |
| `FIELD_ENCRYPTION_KEYS`       | sim          | —                                   | Chaves AES-256 dos dados de saúde (`id:base64`, vírgula entre elas); gere com `pnpm keys:field`           |
| `FIELD_ENCRYPTION_ACTIVE_KEY` | sim          | —                                   | Id da chave que cifra os dados novos                                                                      |

Em `development` os logs saem formatados (pino-pretty); nos demais ambientes, em JSON.

## Scripts

| Script                                     | O que faz                                                                                         |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------- |
| `pnpm dev`                                 | Sobe o ambiente, aplica migrações e inicia a API com recarga automática                           |
| `pnpm dev:api` / `pnpm dev:worker`         | Só a API ou o worker com recarga automática (ambiente já no ar)                                   |
| `pnpm env:up` / `pnpm env:down`            | Sobe ou para o PostgreSQL e o MinIO do `docker-compose.yml`                                       |
| `pnpm build`                               | Compila para `dist/`                                                                              |
| `pnpm openapi:generate`                    | Gera o `openapi.json` (OpenAPI 3.1) a partir do código, sem subir a API nem conectar no banco     |
| `pnpm openapi:check`                       | Regenera o contrato e falha se o `openapi.json` versionado estiver diferente                      |
| `pnpm start:api` / `pnpm start:worker`     | Roda a versão compilada                                                                           |
| `pnpm gamification:backfill [<ids>]`       | Pede ao worker o recálculo da gamificação do histórico (todos ou os alunos informados)            |
| `pnpm test` / `test:watch` / `test:cov`    | Testes (Vitest), sem banco                                                                        |
| `pnpm test:integration`                    | Testes de integração contra o PostgreSQL de `DATABASE_URL`                                        |
| `pnpm lint` / `pnpm typecheck`             | ESLint e TypeScript                                                                               |
| `pnpm arch`                                | Regras de dependência entre módulos e camadas (`test/architecture/`, também rodam em `pnpm test`) |
| `pnpm db:migrate` / `db:seed` / `db:reset` | Migrações, dados iniciais e recriação da base local                                               |

## Estrutura

```
src/
├─ main.api.ts, app.module.ts         processo api
├─ main.worker.ts, worker.module.ts   processo worker
├─ platform/        config, database (+ /health), logging, clock-and-ids, queue, storage, push, mail, realtime
├─ shared-kernel/   errors, http (envelope, cursor, validação), auth, time (semana no fuso), types
└─ modules/         identity, linking, students, library, prescription, execution,
                    progress, gamification, messaging, notifications, files
prisma/             schema.prisma, migrations/, seed/
test/               http/, architecture/, integration/, contract/, fixtures/
```

## Convenções

- Respostas no envelope `{ "data": ... }` (aplicado por um interceptor global); listas paginadas por cursor com `{ data, page }`.
- Erros no formato `{ "error": { code, message, details, traceId } }`; o `traceId` é o mesmo valor do cabeçalho `X-Request-Id` e do log da requisição.
- Tempo e identificadores só pelas portas `Clock` e `IdGenerator` (UUID v7); o lint bloqueia `new Date()`, `Date.now()`, `randomUUID()` e `process.env` fora da `platform`.
- Branch por card (`FT-n-descricao`), um PR por card e commits no padrão Conventional Commits.
