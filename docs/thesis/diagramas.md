# Diagramas finais

Diagramas da versão 1.0 em Mermaid, montados a partir do código: processos de `src/main.*.ts`, módulos e portas de `src/app-ports.module.ts`, fluxo de `POST /v1/sync/push` e modelo de `prisma/schema.prisma`. Para exportar como imagem: `npx @mermaid-js/mermaid-cli -i docs/thesis/diagramas.md -o diagramas.png`, ou colar cada bloco no editor do Mermaid.

## 1. Contexto

```mermaid
flowchart LR
  treinador([Treinador]) -->|prescreve e acompanha| web[Painel web]
  aluno([Aluno]) -->|executa o treino, inclusive offline| app[App mobile]
  web --> api[FitTrack Pro API]
  app --> api
  api --> expo[(Serviço de push do Expo)]
  api --> resend[(Resend: e-mail)]
  api --> s3[(Armazenamento S3-compatível)]
  web -.-> sentry[(Sentry)]
  app -.-> sentry
```

## 2. Containers

```mermaid
flowchart TB
  subgraph Cliente
    web["fittrack-web<br/>React 19 + Vite<br/>Cloudflare Pages"]
    app["fittrack-mobile<br/>Expo SDK 58<br/>SQLite local + fila (outbox)"]
  end
  subgraph Render
    api["Processo api<br/>NestJS + Fastify<br/>HTTP /v1 e WebSocket"]
    worker["Processo worker<br/>pg-boss: outbox, push, jobs"]
    db[("PostgreSQL 17<br/>dados, outbox e filas do pg-boss")]
  end
  web -->|HTTPS, JWT + refresh em cookie| api
  web <-->|WebSocket: chat e avisos| api
  app -->|HTTPS, /sync/push e /sync/pull| api
  api --> db
  worker --> db
  api -->|LISTEN/NOTIFY| db
  worker --> s3[("Bucket de arquivos")]
  api --> s3
  worker --> push[(Expo Push)]
  api --> mail[(Resend)]
  worker --> mail
```

## 3. Módulos da API e dependências

Seta contínua: import permitido pela matriz (`docs/ESTRUTURA.md`, seção 5). Seta tracejada: porta definida embaixo e implementada em cima, ligada na composição.

```mermaid
flowchart BT
  linking --> identity
  files --> linking
  library --> identity
  library --> files
  notifications --> identity
  prescription --> linking
  prescription --> library
  prescription --> notifications
  execution --> identity
  execution --> library
  execution --> prescription
  students --> identity
  students --> linking
  students --> execution
  gamification --> identity
  gamification --> execution
  gamification --> notifications
  progress --> students
  progress --> prescription
  progress --> execution
  progress --> gamification
  messaging --> linking
  messaging --> notifications
  feedback --> identity
  gamification -.->|SESSION_FINISHED_HOOK| execution
  linking -.->|PROFILE_CONTEXT| identity
  notifications -.->|PROFILE_CONTEXT| identity
  gamification -.->|PULL_SOURCES| execution
  linking -.->|PULL_SOURCES| execution
  students -.->|HEALTH_READ_LOG| files
```

Os módulos de `prescription`, `execution`, `progress` e `gamification` têm as camadas `api → application → domain ← infrastructure`; os demais, `controller → service → repository`.

## 4. Sincronização de um treino

```mermaid
sequenceDiagram
  autonumber
  actor A as Aluno
  participant T as Tela (app)
  participant L as SQLite local
  participant F as Fila de envio (src/sync)
  participant P as POST /v1/sync/push
  participant DB as PostgreSQL
  participant G as Gamificação (gancho)
  participant W as Worker

  A->>T: conclui a série
  T->>L: grava a série e a mutação (mesma transação, clientMutationId UUID v7)
  Note over T,L: funciona sem rede
  F->>P: lote de até 100 mutações (com rede)
  loop cada mutação, uma transação
    P->>DB: grava a chave em synced_mutations e o efeito
    alt chave já existe
      P-->>F: DUPLICATE
    else regra violada
      P-->>F: REJECTED (com o erro)
    else sessão ainda não chegou
      P-->>F: DEFERRED (tenta de novo)
    else SESSION_FINISH
      P->>G: recalcula a semana (savepoint na mesma transação)
      G->>DB: dias válidos, sequência, badges, eventos no outbox
      P-->>F: APPLIED + resumo e gamificação
    end
  end
  F->>L: remove da fila o que voltou APPLIED, DUPLICATE ou REJECTED
  Note over F,P: resposta perdida: o reenvio volta DUPLICATE, sem duplicar
  W->>DB: lê o outbox
  W-->>A: notificação e push (badge, semana concluída)
  T->>T: celebração só depois da confirmação do servidor
```

## 5. Modelo de dados (núcleo)

44 tabelas no total; aqui as do fluxo prescrição → execução → gamificação. Identidade (sessões, tokens, consentimentos), saúde (anamnese, medidas, registro de leituras), arquivos, chat e notificações ficam de fora para caber.

```mermaid
erDiagram
  User ||--o| TrainerProfile : tem
  User ||--o| StudentProfile : tem
  User ||--o{ Link : "treinador de"
  User ||--o{ Link : "aluno de"
  Invite |o--o| Link : gera
  User ||--o{ Exercise : cria
  User ||--o{ Mesocycle : prescreve
  Mesocycle ||--o{ PrescribedSession : tem
  PrescribedSession ||--o{ PrescribedItem : tem
  Exercise ||--o{ PrescribedItem : usado_em
  PrescribedSession ||--o{ ExecutedSession : "executada como (RN05)"
  ExecutedSession ||--o{ ExecutedItem : tem
  ExecutedSession ||--o{ ExecutedSet : tem
  PrescribedItem ||--o{ ExecutedSet : referencia
  User ||--o{ SyncedMutation : envia
  User ||--o| GamificationState : tem
  User ||--o{ TrainingDay : tem
  User ||--o{ WeekProgress : tem
  Badge ||--o{ StudentBadge : concedido_como
  User ||--o{ StudentBadge : conquista
  ExecutedSession |o--o{ StudentBadge : origem

  Mesocycle {
    uuid id
    string status "DRAFT, ACTIVE, ARCHIVED"
    int version
    uuid clonedFromId
  }
  ExecutedSession {
    uuid id
    uuid prescribedSessionId
    timestamptz startedAt
    timestamptz finishedAt
    date localDate "no fuso do aluno"
  }
  ExecutedSet {
    uuid id
    decimal loadKg
    int reps
    timestamptz completedAt
  }
  SyncedMutation {
    uuid clientMutationId "chave de idempotência"
    string result "APPLIED, DUPLICATE, REJECTED"
  }
  TrainingDay {
    date localDate
    bool valid
  }
```

A sessão executada aponta para a sessão prescrita e nunca copia a ficha (RN05): editar uma ficha ativa cria um novo mesociclo, e o histórico continua apontando para a versão que foi treinada.
