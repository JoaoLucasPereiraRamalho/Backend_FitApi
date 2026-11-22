# Teste de carga · Sprint 6

**Status:** scripts e massa prontos; **medição pendente** (precisa da homologação). A tabela de resultados abaixo está vazia de propósito: os números só entram depois de rodar o teste no ambiente de homologação, nunca estimados.

## 1. Objetivo e metas

Medir os endpoints críticos com volume próximo do real e comparar com os requisitos não funcionais da ERS.

| Endpoint | Meta (p95) | Requisito |
| --- | --- | --- |
| `GET /v1/students` (carteira) | < 1000 ms | RNF04 |
| `GET /v1/sessions/timeline` (3 páginas por cursor) | < 1000 ms | RNF04 |
| `GET /v1/dashboard` | < 1000 ms | RNF04 |
| `POST /v1/sync/push` (treino inteiro: início, 15 séries e fim) | < 5000 ms | RNF07 (resumo na mesma requisição) |
| `POST /v1/sync/push` (reenvio do mesmo lote) | < 5000 ms, só `DUPLICATE` | idempotência |

Taxa de erro aceita: menos de 1% (`http_req_failed`).

## 2. Massa de dados

`test/perf/seed-load.ts` cria, no banco apontado por `DATABASE_URL`:

- 1 treinador (`perf-trainer@perf.local`) com 15 exercícios próprios;
- 200 alunos (`perf-student-N@perf.local`, ajustável com `PERF_STUDENTS`), todos com vínculo ativo;
- para cada aluno, ficha ativa com 3 sessões × 5 exercícios;
- 6 meses de histórico (`PERF_MONTHS`): 3 treinos por semana, 15 séries por treino. Com os valores padrão, são cerca de 15,6 mil sessões e 234 mil séries.

A senha de todas as contas vem de `PERF_PASSWORD`. O script recusa rodar se a massa já existe.

## 3. Como rodar

O k6 não está instalado no ambiente de desenvolvimento; instale-o na máquina que vai disparar a carga (veja a documentação oficial do k6).

```bash
# 1. Massa (uma vez, contra o banco de homologação)
DATABASE_URL=... PERF_PASSWORD=... pnpm perf:seed

# 2. Leituras do treinador: 20 usuários virtuais por 3 minutos
k6 run -e BASE_URL=https://<homologacao>/v1 -e PERF_PASSWORD=... test/perf/k6/trainer-reads.js

# 3. Envio de treinos: 50 alunos, 4 treinos cada (com reenvio de cada lote)
k6 run -e BASE_URL=https://<homologacao>/v1 -e PERF_PASSWORD=... test/perf/k6/sync-push.js
```

Os limites do item 1 estão nos `thresholds` dos scripts: o k6 sai com erro se algum passar.

**Cuidado:** o login tem limite de taxa e bloqueio por falhas. O `sync-push.js` entra uma vez por iteração; se a homologação tiver o limite de login mais baixo que o padrão, reduza os usuários virtuais.

## 4. Resultados

Preencher depois de rodar (ambiente, data, versão da API e plano do banco).

| Endpoint | p50 | p95 | p99 | Erros | Dentro da meta? |
| --- | --- | --- | --- | --- | --- |
| `GET /v1/students` | | | | | |
| `GET /v1/sessions/timeline` | | | | | |
| `GET /v1/dashboard` | | | | | |
| `POST /v1/sync/push` | | | | | |
| `POST /v1/sync/push` (reenvio) | | | | | |

## 5. Consultas a conferir com `EXPLAIN (ANALYZE, BUFFERS)`

Rodar na homologação, com a massa criada, para os casos em que o p95 passar da meta:

- **Timeline** (`progress/infrastructure/prisma-timeline.reader.ts`): o `CROSS JOIN LATERAL` precisa usar `executed_sessions(student_id, finished_at)` em cada aluno (`Index Scan Backward`), sem `Seq Scan` em `executed_sessions`.
- **Carteira e painel** (`execution/infrastructure/prisma-session-history.repository.ts`, `activityOf`): o `GROUP BY student_id` com `MAX(finished_at)` deve usar o mesmo índice.
- **Evolução** (`progress/infrastructure/prisma-performed-sets.reader.ts`): filtra por `student_id` e `local_date`; se aparecer `Seq Scan` ou filtro caro em `local_date`, o candidato é um índice `executed_sessions(student_id, local_date)`.
- **Pull** (`execution/sync-pull.query.ts`): filtra por `student_id` e ordena por `(updated_at, id)`; com histórico grande por aluno, o candidato é `executed_sessions(student_id, updated_at, id)`.

Índice novo só entra com o plano antes e depois anotados aqui, numa migração própria.

## 6. Pontos já conhecidos

- A carteira (`GET /students`) junta vínculos e perfis pelas APIs públicas e pagina em memória; com 200 alunos isso é esperado dentro da meta, mas é o primeiro lugar a olhar se não for.
- O painel faz um número fixo de consultas agregadas para a carteira inteira (vínculos, perfis, status, fichas ativas, sessões dos últimos 14 dias, atividades recentes), sem uma consulta por aluno.
- `POST /sync/push` processa uma mutação por transação; um treino de 17 mutações são 17 transações curtas.
