# Índice de evidências da monografia

Liga cada decisão do projeto ao que a comprova nos repositórios e ao capítulo em que entra. Caminhos sem prefixo são deste repositório (`fittrack-api`); os dos outros levam o nome do repositório. A ERS e o ADR v2 (com os ADR-002 e ADR-005) são documentos do TCC fora dos repositórios; aqui aparecem só como origem.

Capítulos: **M** metodologia, **A** arquitetura e implementação, **R** resultados, **C** conclusão e trabalhos futuros.

## 1. Decisão → evidência → capítulo

| # | Decisão | Origem | Evidência | Cap. |
| --- | --- | --- | --- | --- |
| 1 | Monólito modular (NestJS, Prisma, PostgreSQL, pg-boss) em vez de microsserviços | ADR v2 | `docs/ESTRUTURA.md` (seções 1 a 5); 12 módulos em `src/modules/`; dois processos, `main.api.ts` e `main.worker.ts` | A |
| 2 | Três repositórios (API, painel web, app) com contrato OpenAPI gerado do código | ADR-002 | `openapi.json` (114 operações) e `pnpm openapi:check` no CI; workflow `Release`; clientes gerados com orval (`fittrack-web/src/api/generated`, `fittrack-mobile/src/api/generated`) | A |
| 3 | Matriz de dependências entre módulos; efeitos para cima só por porta ou evento | ADR v2 | `docs/ESTRUTURA.md`, seção 5; `src/app-ports.module.ts`, `src/personal-data-ports.module.ts` | A |
| 4 | Offline primeiro com fila própria (outbox no SQLite, `clientMutationId` UUID v7) em vez de PowerSync | ADR-005, spike FT-5 | `docs/spikes/sync.md` (50 execuções, 1000 de 1000 séries); `fittrack-mobile/src/sync`; `POST /v1/sync/push` (`docs/API.md`, seção 6) | A, R |
| 5 | O cliente registra fatos; o servidor decide as consequências (dia válido, semana, sequência, badges, 1RM) | ERS (RN06 a RN12) | `docs/API.md`, seção 1; regras do mobile e do web sem cálculo de gamificação; módulo `gamification` (nível B) | A |
| 6 | Gamificação por recálculo completo e determinístico | Sprint 7 | `src/modules/gamification/__tests__/determinism.spec.ts` (100 históricos); `pnpm gamification:backfill` (`src/main.backfill.ts`) | A, R |
| 7 | Gancho na transação da finalização (savepoint) para a semana corrente | Sprint 7 | `SESSION_FINISHED_HOOK` (execution) implementado em gamification; `docs/ESTRUTURA.md`, "Como execution aciona a gamificação" | A |
| 8 | Outbox transacional e worker para efeitos fora da transação (notificações, push, exportação) | ADR v2 | `src/platform/outbox`, `src/event-handlers.module.ts`, `src/worker.module.ts` | A |
| 9 | Tempo e ids injetados (`Clock`, UUID v7), sem `new Date()` fora da plataforma | ESTRUTURA | Regra de lint e `test/architecture/clock-and-ids-lint.spec.ts` | M, A |
| 10 | Autenticação: JWT EdDSA de 15 min, refresh rotativo com detecção de reuso, cookie HttpOnly na web | ERS (RNF de segurança) | `docs/API.md`, seção 3; `docs/security/review-01.md`; `test/security` | A, R |
| 11 | Posse responde `404`, nunca `403` | API.md | Teste de matriz rota × perfil (`test/security`, FT-54) | R |
| 12 | LGPD: cifra AES-256-GCM na aplicação, registro de leituras de saúde, consentimentos, exportação e exclusão com prazo | ERS (RNF05) | `docs/privacy/data-map.md`; rotas `/me/consents`, `/me/data-export`, `DELETE /me` | A, R |
| 13 | Acessibilidade WCAG 2.1 AA nos dois clientes | ERS | `fittrack-web/e2e/accessibility.e2e.ts` (axe, temas claro e escuro); `fittrack-mobile/src/theme/contrast.test.ts`; `fittrack-mobile/docs/a11y/review-01.md` | R |
| 14 | Testes de ponta a ponta do painel com Playwright contra a API com seed | Sprint 9 | `fittrack-web/e2e/trainer-flows.e2e.ts`, workflow `E2E` | M, R |
| 15 | Tempo real por WebSocket (`ws`) e push pelo HTTP do Expo | Sprint 8 | `src/platform/realtime`, `src/platform/push/expo-push-provider.ts` | A |
| 16 | E-mail pela API HTTP do Resend, sem SDK | Sprint 10 | `src/platform/mail/resend-mailer.ts` | A |
| 17 | Versão mínima do app por plataforma (`426 UPDATE_REQUIRED`) | Sprint 9 | `AppVersionGuard`; `fittrack-mobile/src/core/UpdateGate.tsx` | A |
| 18 | Gráficos sem biblioteca (SVG no web, Views no mobile), com tabela alternativa | Sprint 6 | `fittrack-web/src/features/progress`, `fittrack-mobile/src/features/progress` | A |
| 19 | Homologação e produção no Render, painel no Cloudflare Pages, publicação manual com aprovação | Sprint 9 | `render.yaml`, `render.production.yaml`, `docs/operations/production.md`, `.github/workflows/deploy-*.yml` | A |
| 20 | Resposta a incidentes e simulação de banco fora | Sprint 10 | `docs/operations/incidentes.md` | R |
| 21 | Cortes: entrar com Google ou Apple (FT-71), avaliações físicas completas | Sprints 9 e 10 | `docs/beta/backlog-pos-beta.md`, seção 3 | C |

## 2. Relatórios e números

| Documento | O que traz | Cap. |
| --- | --- | --- |
| `docs/spikes/sync.md` | Comparação fila própria × PowerSync, queda de rede, decisão do ADR-005 | A, R |
| `fittrack-mobile/docs/spikes/performance.md` (branch `spike/perf`) | Metas e método de desempenho no aparelho (FT-6) | M |
| `docs/perf/sprint-06.md` | Plano, massa e scripts de carga (k6) | M |
| `docs/perf/relatorio-final.md` | Início × fim: confiabilidade, determinismo, gravações, carregamento do painel | R |
| `docs/security/review-01.md` | Revisão de segurança, riscos aceitos | R |
| `docs/privacy/data-map.md` | Inventário de dados, bases legais, retenção | R |
| `fittrack-mobile/docs/a11y/review-01.md` | Checklist de acessibilidade e desempenho do app | R |
| `docs/beta/backlog-pos-beta.md` | Triagem final, limitações e trabalhos futuros | R, C |
| `docs/operations/incidentes.md` | Plano de incidentes e simulação | R |
| `docs/thesis/diagramas.md` | Contexto, containers, módulos, sincronização, modelo de dados | A |

## 3. Números do projeto (versão 1.0)

| Medida | API | Web | Mobile |
| --- | --- | --- | --- |
| Commits | 117 | 40 | 50 |
| Testes automatizados (unitários e de componente/HTTP) | 772 em 129 arquivos | 158 em 33 arquivos | 290 em 53 suítes |
| Outros testes | 33 arquivos de integração com PostgreSQL (CI) | 8 fluxos E2E e auditoria axe (Playwright) | — |
| Estrutura | 12 módulos, 44 tabelas, 17 migrações, 114 operações HTTP | 8 features | 10 features, banco local com migrações próprias |

Os números de testes são da última execução local (23/11/2026); os de integração e E2E rodam no CI.
