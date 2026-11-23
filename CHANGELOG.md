# Changelog

Todas as mudanças relevantes da API. Segue o [Versionamento Semântico](https://semver.org/lang/pt-BR/): versão **maior** quando o contrato (`openapi.json`) quebra um cliente (campo ou rota removidos, tipo alterado), **menor** para rota ou campo novo, **correção** para o resto. As entradas saem dos commits (Conventional Commits).

## [1.0.0] - 2026-11-23

Primeira versão estável (2026-11-15 a 2026-11-23).

### Funcionalidades

- **api:** generate openapi contract from code
- **database:** add prisma setup and unit of work
- **database:** add identity and linking models
- **database:** add library and prescription models
- **database:** add execution and gamification models
- **database:** add messaging, files, anamnesis models and indexes
- **database:** seed catalogs, badges and system settings
- **execution:** add execution domain model and rules
- **execution:** add session use cases
- **execution:** add today workout and session history
- **execution:** add abandoned session auto-close job
- **execution:** finalize session on server and expose summary
- **feedback:** add feedback entry point
- **files:** add signed upload urls and confirmation
- **files:** add signed downloads and orphan cleanup job
- **files:** add chat attachments and student attachments
- **gamification:** scaffold gamification module
- **gamification:** hook session finished to recalculation queue
- **gamification:** add valid training day rule
- **gamification:** persist valid training days
- **gamification:** add week rules
- **gamification:** add streak computation
- **gamification:** add recalculation use case
- **gamification:** add badge criteria
- **gamification:** award badges idempotently
- **gamification:** add recalculation job
- **gamification:** add backfill job
- **gamification:** add weekly close job
- **gamification:** add streak at risk detection
- **gamification:** handle late synced sessions
- **gamification:** add gamification read endpoints
- **gamification:** add trainer read of student badges and weeks
- **identity:** add user model and password hashing
- **identity:** add trainer registration endpoint
- **identity:** add login with account lockout
- **identity:** add email verification and password reset
- **identity:** add me and config endpoints
- **identity:** add jwt access tokens with strict validation
- **identity:** add rotating refresh tokens and logout
- **identity:** deliver refresh token per client type and list sessions
- **identity:** add auth guards, roles and current user decorator
- **identity:** add student registration
- **library:** add exercise list and detail endpoints
- **library:** add exercise create, update and archive
- **library:** add exercise alternatives
- **library:** add base exercise seed data
- **library:** seed base exercises
- **linking:** add trainer invites
- **linking:** add public invite lookup
- **linking:** add invite acceptance and link creation
- **linking:** add link termination and ownership guard
- **messaging:** add conversations and messages endpoints
- **messaging:** add websocket gateway
- **messaging:** notify recipients of new messages
- **notifications:** add in-app notifications and new workout notice
- **notifications:** add push device registration
- **notifications:** add notification preferences
- **notifications:** add push delivery
- **notifications:** add reminder and streak-at-risk delivery
- **platform:** add rate limiting, cors and security headers
- **platform:** add pg-boss queue and worker entrypoint
- **platform:** add field encryption for health data
- **platform:** enforce minimum app version
- **prescription:** add domain entities and invariants
- **prescription:** add mesocycle state machine
- **prescription:** add mesocycle repository and mapper
- **prescription:** add mesocycle draft endpoints
- **prescription:** add mesocycle activation and archiving
- **prescription:** add mesocycle cloning
- **prescription:** add versioning for active mesocycles
- **prescription:** add templates
- **prescription:** add student active mesocycle endpoints
- **privacy:** add consent versions and privacy screens
- **privacy:** add personal data export
- **privacy:** add account deletion
- **progress:** add timeline endpoints
- **progress:** add volume and best-set calculations
- **progress:** add exercise progress endpoints
- **progress:** add epley 1rm estimation
- **progress:** expose estimated 1rm
- **progress:** add trainer dashboard endpoint
- **seed:** add demo data command
- **students:** add anamnesis with versioning
- **students:** add trainer anamnesis read with access audit
- **students:** add body measurements
- **students:** add student summary and trainer notes
- **students:** add trainer students list endpoint
- **students:** add provisional student status
- **students:** add definitive student status rule
- **sync:** add idempotent sync push endpoint
- **sync:** add sync pull endpoint

### Correções

- **identity:** keep account deletion scheduled when the notice email fails
- **identity:** add GET and PATCH /me
- **platform:** deliver emails through the Resend HTTP API
- **platform:** run the worker in staging
- **push:** add timeout to expo push requests

### Documentação

- **perf:** add final performance and reliability report
- **privacy:** add data map and retention policy
- **thesis:** add results and discussion drafts
- add readme and reference documents
- document local development setup
- record sync spike results and decision
- add security review report
- record post-beta backlog and future work
- add incident response plan
- add thesis evidence index and final diagrams
- add demo script

### Testes

- **gamification:** add determinism test
- **perf:** add load test scripts and report
- **security:** add authorization matrix test
- **sync:** add randomized idempotency test

### Integração contínua

- add api pipeline
- add pull request template
- publish openapi json on release

### Manutenção

- **api:** add docker compose with postgres and s3-compatible storage
- **security:** fix findings from dependency and input review
- estrutura inicial da api
- update api contract for gamification
- update api contract for chat, push and attachments
- add production deployment pipeline
- final cleanup and documentation update
