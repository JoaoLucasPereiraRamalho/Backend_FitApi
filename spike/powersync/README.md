# Spike FT-5 · PowerSync

Avaliação do PowerSync com o mesmo cenário da fila própria: aluno com ficha de 5 exercícios x 4 séries, 20 séries registradas offline e enviadas ao reconectar. Só existe na branch `spike/sync`.

## Como funciona aqui

- **Leitura:** o serviço PowerSync lê o Postgres por replicação lógica e entrega ao aparelho só as sessões e séries do aluno do token (`config/sync-config.yaml`).
- **Escrita:** o app grava nas tabelas locais do PowerSync; o conector do app traduz cada escrita numa mutação e envia ao mesmo `POST /v1/sync/push` da fila própria. O `clientMutationId` vai no `_metadata` da escrita, então o reenvio é reconhecido como `DUPLICATE`.
- **Autenticação:** a API assina um JWT RS256 (`GET /v1/spike/powersync/token`, aluno em `X-Student-Id`) e publica a chave em `GET /v1/spike/powersync/jwks`, que o serviço consulta.

## Rodar

Pré-requisitos: Docker com Compose v2 e o SDK do Android com NDK (o app precisa de build de desenvolvimento; o Expo Go não carrega o módulo nativo).

```bash
# fittrack-api (branch spike/sync)
docker compose -f spike/powersync/docker-compose.yaml up -d --wait
export DATABASE_URL=postgresql://fittrack:fittrack@localhost:5433/fittrack?schema=public
pnpm prisma migrate deploy
npx tsx prisma/seed/spike-sync-fixture.ts
pnpm dev:api

# fittrack-mobile (branch spike/sync), no .env:
#   EXPO_PUBLIC_API_URL=http://10.0.2.2:3000/v1
#   EXPO_PUBLIC_POWERSYNC_URL=http://10.0.2.2:8080
npx expo run:android
```

No app: Treinos > "Abrir spike do PowerSync". Para o teste de rede: modo avião, registrar as 20 séries, finalizar, reconectar e conferir "Na fila de envio: 0" e as 20 séries no Postgres.

O script de inicialização do Postgres (`init/01-powersync.sql`) só roda na criação do volume. Para recomeçar: `docker compose -f spike/powersync/docker-compose.yaml down -v`.

## O que foi verificado e o que falta

| Item                                                                                                  | Situação                                            |
| ----------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| Papel de replicação, publicação e slot `pgoutput` no Postgres 17 com `wal_level=logical`              | Verificado                                          |
| Consultas do sync config contra as colunas reais                                                      | Verificado                                          |
| JWKS cru e token RS256 conferido pela chave pública (`test/integration/spike-powersync-auth.spec.ts`) | Verificado                                          |
| Tradução das escritas do PowerSync para o `/sync/push`, com falhas injetadas (testes do mobile)       | Verificado                                          |
| Upload contra a API real com resposta perdida no meio: 1 sessão, 20 séries, 22 chaves                 | Verificado                                          |
| Serviço PowerSync no Docker lendo o Postgres e aceitando o token                                      | Falta rodar (Docker indisponível no ambiente usado) |
| Build nativo do app com `op-sqlite` 18 no React Native 0.88                                           | Falta rodar (sem NDK no ambiente usado)             |
| Modo avião com 20 séries no emulador                                                                  | Falta rodar                                         |

## Esforço

- **Servidor:** três serviços a mais (PowerSync, MongoDB em replica set ou Postgres para o armazenamento de buckets) e replicação lógica no Postgres.
- **API:** emissão de JWT e JWKS. Na versão real, depende da autenticação do FT-10 estar pronta antes.
- **App:** schema local, conector, tradução das escritas para o contrato e tela. As regras de envio (idempotência, `DEFERRED`, `REJECTED`) continuam sendo do nosso backend: o PowerSync não elimina o `/sync/push`.
- **Comparação:** a fila própria foi feita só com o que o app já tinha (`expo-sqlite`, NetInfo) e roda no Expo Go.

## Complexidade e riscos

- **Versões:** o `@powersync/react-native` 2.4.1 exige `@op-engineering/op-sqlite` de 17.1 a 18.x, e a atual é a 19; por isso a 18.2.5 está fixada à mão (o `expo install` escolheria a 19). O pacote declara testes com Expo 56 e React Native 0.85; o projeto usa SDK 58 e 0.88.
- **Dois SQLite no app:** `op-sqlite` (PowerSync) e `expo-sqlite` (resto do app). O README do SDK cita conflito de SQLite no iOS com `expo-updates`.
- **Sem Expo Go:** o módulo é nativo, então todo teste no aparelho exige build de desenvolvimento.
- **Regras duplicadas:** quem vê o quê fica no sync config, além da regra de posse da API; as duas precisam andar juntas.
- **Recusa do servidor:** uma escrita `REJECTED` precisa encerrar a transação, senão a fila trava. A linha local some no próximo checkpoint, e o app precisa avisar o aluno.
- **Nova tentativa:** `DEFERRED` e falha de rede fazem o `uploadData` lançar erro, e o SDK tenta de novo com a espera dele, não com a espera crescente da fila própria.

## Custo e limites

PowerSync Cloud, página de preços consultada em 17/11/2026:

| Plano | Preço                  | Limites                                                                                                                                                                    |
| ----- | ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Free  | US$ 0                  | 2 GB sincronizados por mês, 500 MB armazenados, 50 clientes simultâneos, 2 instâncias; projeto desativado após 1 semana sem uso (outro trecho da página fala em 2 semanas) |
| Pro   | a partir de US$ 49/mês | 30 GB sincronizados, 10 GB armazenados, 1.000 clientes simultâneos; sem desativação                                                                                        |

- **Open Edition (autohospedado):** sem custo de licença, mas exige hospedar o contêiner do serviço e o MongoDB (ou Postgres de buckets).
- **Postgres da homologação:**
  - o Render só libera replicação lógica com disco de 10 GB e workspace Professional, por pedido ao suporte;
  - no Neon, o compute fica ativo enquanto o PowerSync está conectado, consumindo horas de compute.

## Fontes

- [React Native e Expo SDK](https://docs.powersync.com/client-sdk-references/react-native-and-expo)
- [Preços](https://www.powersync.com/pricing)
- [Configuração do banco](https://docs.powersync.com/installation/database-setup)
- [Sync Streams: consultas](https://docs.powersync.com/sync/streams/queries)
- [Exemplo de autohospedagem](https://github.com/powersync-ja/self-host-demo)
