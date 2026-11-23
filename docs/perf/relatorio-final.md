# Relatório final de desempenho e confiabilidade

**Versão medida:** 1.0.0 (fim da Sprint 10). **Data:** novembro de 2026.
Compara as medições do início (spikes da Sprint 2 e plano de carga da Sprint 6) com a versão final, contra as metas da ERS. Medição que precisa de ambiente que não existiu fica marcada como **pendente**, sem número estimado.

## 1. Resumo

| Requisito | Meta | Início | Fim (1.0) | Situação |
| --- | --- | --- | --- | --- |
| Sincronização sem perda nem duplicata (queda de rede) | 0 perdas, 0 duplicatas | Spike FT-5: 50 de 50 execuções, 1000 de 1000 séries, contra a API real com proxy derrubando a conexão | 60 de 60 treinos sem perda nem duplicata, fila vazia no fim (`fittrack-mobile/src/sync/failure-injection.test.ts`) | atende |
| Determinismo da gamificação (RNF06) | Mesmo estado final em qualquer ordem de chegada | Teste do FT-46 com 100 históricos | 100 de 100 históricos com o mesmo estado, embaralhados e com reenvios (`src/modules/gamification/__tests__/determinism.spec.ts`, 7,1 s) | atende |
| Registro de série no aparelho | ≤ 5 s para 500 gravações | Spike FT-6: sem números (faltou aparelho) | 34 a 57 ms por rodada de 500 (5 rodadas); Sprint 9: 125 a 219 ms | atende (só no Node) |
| Leituras do treinador (RNF04) | p95 < 1000 ms | Plano e scripts (Sprint 6) | — | **pendente** |
| Envio de treino inteiro (RNF07) | p95 < 5000 ms | Plano e scripts (Sprint 6) | — | **pendente** |
| Abertura a frio do app | ≤ 2 s (pior ≤ 3 s) | — | — | **pendente** (aparelho) |
| Toque até o quadro | ≤ 100 ms (pior ≤ 200 ms) | — | — | **pendente** (aparelho) |
| Painel web, carregamento do login | LCP ≤ 2,5 s | — | 0,29 s local; 1,64 s em 4G lento com CPU ×4; 172 KB de JS (Sprint 9) | atende |

## 2. Confiabilidade

### Queda de rede

O spike mediu as duas opções de sincronização contra a API real (`docs/spikes/sync.md`). A versão final repete o cenário no cliente: 60 treinos registrados pelas mesmas funções das telas, com cinco tipos de falha sorteados entre as ações (sem rede, tempo esgotado depois de o servidor gravar, erro 500, resposta cortada e 429), semente fixa por treino. Em todos, a fila terminou vazia e o servidor simulado ficou com exatamente as séries que restaram no aparelho. O lado do servidor (chave `clientMutationId` gravada na mesma transação que o efeito) é coberto pelos testes de integração de `/sync/push`, que rodam no CI com PostgreSQL.

| Medida | Início (spike, API real) | Fim (cliente, servidor simulado) |
| --- | --- | --- |
| Execuções | 50 | 60 |
| Perdas / duplicatas | 0 / 0 | 0 / 0 |
| Fila vazia no fim | 50 de 50 | 60 de 60 |

### Determinismo

O recálculo completo da gamificação (FT-46) recebe 100 históricos aleatórios, cada um aplicado em ordem embaralhada e com sessões repetidas; o estado final (dias válidos, semanas, sequência e badges) é comparado com o da ordem cronológica. Nenhuma divergência, como no fim da Sprint 7.

## 3. Desempenho

### Gravações no aparelho

`saveLocalSet` grava a série e a linha da fila na mesma transação, no SQLite embutido do Node, com banco em memória. Cinco rodadas de 500 gravações: 57, 54, 44, 34 e 54 ms; média de 0,07 a 0,11 ms por gravação e pior caso de 8 ms (o relógio do Jest tem resolução de 1 ms). Na Sprint 9 o mesmo caminho deu 125 a 219 ms por rodada; a diferença não indica ganho de código, porque as duas são amostras pequenas no Node, sem o disco do aparelho. O número que vale é o do aparelho, com o método do spike FT-6 (`fittrack-mobile/docs/a11y/review-01.md`).

### Carga da API

Não foi possível rodar: a homologação não chegou a ter a massa de dados, e o k6 não está no ambiente de desenvolvimento. Os scripts, a massa (200 alunos, cerca de 234 mil séries) e as consultas a conferir estão em `docs/perf/sprint-06.md`; os `thresholds` dos scripts já reprovam o teste se a meta não for atingida.

## 4. Pendências para fechar o relatório

1. Rodar `pnpm perf:seed` e os dois scripts do k6 contra a homologação (com o worker ligado) e preencher a seção 4 de `docs/perf/sprint-06.md`.
2. Gerar um build de distribuição interna e medir abertura a frio, toque até o quadro e rolagem num Android de entrada.
3. Repetir o teste de queda de rede do spike contra a API final, com o proxy, para ter o número de ponta a ponta.
