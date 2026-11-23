# Resposta a incidentes

Vale para a produção (`docs/operations/production.md`). A equipe é uma pessoa: o desenvolvedor responde a todos os incidentes; o orientador é avisado nos de severidade 1 e 2 enquanto o beta durar.

## 1. Severidade e prazos

| Severidade | Exemplos | Primeira resposta | Contorno ou reversão | Aviso aos usuários |
| --- | --- | --- | --- | --- |
| **1 · fora do ar ou dado exposto** | API sem responder, banco fora, vazamento de chave ou de dado pessoal, treinos perdidos | 30 min (horário comercial) / 2 h (fora) | 2 h | E-mail aos treinadores do beta assim que houver contorno; dado pessoal exposto segue a seção 4 |
| **2 · fluxo principal quebrado** | Login, envio do treino ou ativação da ficha falhando para todos; worker parado (outbox crescendo) | 2 h | 1 dia útil | Se passar de 4 h |
| **3 · degradado** | Push ou e-mail atrasados, tela com erro para alguns, lentidão | 1 dia útil | Próxima versão | Não |

O app continua registrando treinos sem rede: com a API fora, o aluno treina e sincroniza depois. Por isso "API fora" é severidade 1 para o painel, mas o risco de perder treino é baixo.

## 2. Como o incidente chega

| Sinal | Onde | Quem vê |
| --- | --- | --- |
| `GET /v1/health/ready` falhando 2 vezes seguidas (a cada 5 min) | Monitor externo de disponibilidade | Alerta por e-mail |
| Deploy com falha ou serviço reiniciando | Render > Notifications | Alerta por e-mail |
| Erros no painel e no app (com `traceId` da API quando houver) | Sentry dos dois clientes | Painel do Sentry, alerta de erro novo |
| Erros 5xx e lentidão da API | Logs JSON do Render (`level: 50`, `responseTime` em ms, `requestId`) | Busca no painel de logs |
| Relato de usuário | `POST /v1/feedback` (tabela `feedback` e e-mail para `SUPPORT_EMAIL`) | Caixa do suporte |

A API não tem rastreamento de erros externo nem painel de métricas: erro e latência saem dos logs. A retenção dos logs é a do plano do Render (confirmar no painel ao criar a produção); para guardar mais tempo, ligar um log stream para um serviço externo. Os logs não têm senha, token, e-mail, anamnese, medidas nem texto de mensagem (`platform/logging/redaction.ts`).

## 3. Roteiro

1. **Confirmar:** abrir `/v1/health/live` e `/v1/health/ready`. `live` 200 e `ready` 503 é banco; os dois sem resposta é o processo ou a rede do Render.
2. **Registrar:** anotar a hora de início e o primeiro sinal na tabela da seção 5.
3. **Conter:**
   - versão nova com defeito: reverter (`production.md`, seção 4), antes de investigar;
   - banco fora: status do PostgreSQL no Render; se for perda de dado, restaurar o backup (`docs/privacy/data-map.md`, seção 4);
   - worker parado: reiniciar o serviço; os eventos esperam no outbox e são entregues depois, sem duplicar;
   - provedor de push ou de e-mail fora: nada a fazer na API (o outbox tenta de novo; e-mail falho fica no log); acompanhar o status do provedor;
   - chave vazada: trocar a chave (`production.md`, seção 4) e encerrar as sessões se for a de assinatura do JWT.
4. **Investigar:** buscar o `traceId` do relato (é o `requestId` do log) e os `level: 50` do período.
5. **Corrigir:** teste que reproduz, correção, versão nova pelo fluxo normal.
6. **Encerrar:** preencher a tabela e, para severidade 1 e 2, escrever em poucas linhas a causa e o que muda para não repetir.

## 4. Dado pessoal exposto (LGPD, art. 48)

Conter primeiro (revogar a chave, tirar o recurso do ar). Depois, levantar quais titulares e quais dados foram afetados, comunicar os titulares e avaliar a comunicação à ANPD no prazo da regulamentação vigente. Guardar o registro do que foi feito, inclusive quando a avaliação concluir que não havia risco relevante.

## 5. Registro

| Data | Severidade | Sinal | Duração | Causa | O que mudou |
| --- | --- | --- | --- | --- | --- |
| 23/11/2026 | 1 (simulação) | `/health/ready` 503 | — | Banco inacessível (simulação local) | Ver seção 6 |

## 6. Simulação: banco fora do ar

Feita em 23/11/2026 com a versão 1.0 compilada (`node dist/main.api.js`), `NODE_ENV=production` e a `DATABASE_URL` apontando para uma porta sem PostgreSQL. Variáveis de teste, nenhuma de produção.

| Verificação | Esperado | Obtido |
| --- | --- | --- |
| O processo sobe sem banco | Sobe e responde | Subiu; `/health/live` respondeu `200` em 22 ms |
| Detecção | `/health/ready` com `503` | `503` em 10 ms, `{"status":"down","checks":{"database":"down"}}` |
| Erro para o cliente | Sem detalhe interno, com `traceId` | `500 INTERNAL_ERROR`, "Erro interno.", com `traceId` |
| Rastreio do relato | `traceId` igual ao `requestId` do log | Igual; o log traz o erro do Prisma ("Can't reach database server") |
| Dados sensíveis no log | Nenhum | E-mail e senha do login não apareceram no log |
| Reconexão do tempo real | Tenta de novo sem derrubar o processo | `PgRealtimeListener` tentou em 1, 2 e 4 s, sem sair |

Achados:

- Com o banco fora, as rotas respondem `500` em vez de `503`; o cliente mostra o erro genérico com o `traceId`, o que basta para o beta. Responder `503` com `Retry-After` quando o Prisma não alcança o banco fica como melhoria futura.
- O monitor externo precisa olhar `/health/ready`, não `/health/live`: `live` continua `200` com o banco fora, de propósito, para o Render não reiniciar o processo à toa.
