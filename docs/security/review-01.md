# Revisão de segurança 01

**Escopo:** `fittrack-api` (HTTP e WebSocket), `fittrack-web` e `fittrack-mobile`.
**Data:** novembro de 2026, antes do beta fechado.
**Referência:** OWASP API Security Top 10, edição 2023 (a vigente na data da revisão).

## 1. Método

1. **Inventário de rotas** a partir do `openapi.json`: 101 operações (11 públicas, 27 só de treinador, 27 só de aluno, 36 para qualquer usuário autenticado). O papel exigido sai da descrição da operação ("Só para: ..."), que é escrita pelo mesmo decorator `@Roles` que o guarda aplica.
2. **Matriz rota × perfil automatizada** (`test/security/authorization-matrix.spec.ts`), rodando no CI. Cada rota é chamada com cinco perfis: anônimo, aluno vinculado ao treinador A, treinador A, treinador B (de outro aluno) e aluno sem vínculo.
3. **Revisão das entradas:** validação, limites de tamanho e paginação, limite de taxa nas rotas sensíveis. A validação ganhou um teste de arquitetura (`test/architecture/input-validation.spec.ts`).
4. **Dependências e segredos:** `pnpm audit` nos três repositórios, varredura de segredos no histórico e no código, e monitoramento do GitHub (Dependabot) configurado em `.github/dependabot.yml` nos três.
5. **Fronts:** onde os tokens ficam, uso de HTML cru e links externos.

## 2. Matriz de autorização

Regras conferidas para cada operação (as que mudam o estado dos próprios perfis do teste, como logout e encerrar vínculo, têm testes no fluxo de cada uma):

| Perfil                                  | Resultado esperado                                         |
| --------------------------------------- | ---------------------------------------------------------- |
| Anônimo em rota protegida               | `401`                                                      |
| Anônimo em rota pública                 | nunca `401`                                                |
| Papel errado                            | `403 FORBIDDEN`                                            |
| Papel certo                             | nem `401` nem `403`                                        |
| Treinador B em rota `{studentId}`       | `404` (posse; não revela que o aluno existe)               |
| Treinador B ou aluno sem vínculo em `{conversationId}` | `404`                                       |
| Qualquer perfil                         | nunca `5xx`                                                |

Resultado: todas as operações passaram, sem exceção na configuração. Como a lista vem do contrato, rota nova entra na matriz sem precisar lembrar dela.

## 3. Checklist OWASP API Top 10 (2023)

| Risco | Situação | Evidência |
| --- | --- | --- |
| API1 Autorização por objeto | Atendido | Posse no caso de uso via `linking` e `StudentOwnershipGuard`; recurso de outro responde `404`; matriz da seção 2. |
| API2 Autenticação | Atendido | Senha com Argon2id; access token curto em memória; refresh rotativo com detecção de reuso; bloqueio por tentativas (`423 ACCOUNT_LOCKED`); WebSocket autentica na primeira mensagem (token fora da URL) e fecha com `4401`. |
| API3 Autorização por propriedade | Atendido | Respostas montadas por mapper com campos explícitos; entradas com schema Zod estrito, sem repasse do corpo para o Prisma. |
| API4 Consumo de recursos | Atendido, com correção | Corpo HTTP limitado a 1 MB; paginação com máximo de 100; limite de taxa global (100/min) e específico em login, envio de e-mail, convites, criação e consulta pública; uploads por URL assinada com tamanho e tipo validados. **Corrigido:** mensagem do WebSocket limitada a 16 KB (o padrão do adaptador era 1 MB). |
| API5 Autorização por função | Atendido | Guarda global exige token; `@Public()` explícito; `@Roles` por rota; matriz da seção 2. |
| API6 Fluxos de negócio sensíveis | Atendido | Convites com limite de uso e expiração; idempotência por `Idempotency-Key`/`clientMutationId`; gamificação recalculada no servidor a partir dos fatos. |
| API7 SSRF | Não se aplica | A API não busca URLs informadas pelo usuário; o push vai para um endereço fixo da Expo. |
| API8 Configuração | Atendido | CORS com lista de origens; erro padrão sem stack; logs com redação de campos sensíveis; documentação OpenAPI desligada em produção; configuração validada na subida. |
| API9 Inventário | Atendido | Todas as rotas sob `/v1`, `openapi.json` versionado e comparado no CI. |
| API10 Consumo de APIs de terceiros | Atendido | Resposta da Expo Push validada com schema, com tempo limite (corrigido, achado 5) e novas tentativas pelo outbox; o armazenamento só é usado por URL assinada de curta duração. |

## 4. Achados e correções

| # | Achado | Severidade | Correção |
| - | ------ | ---------- | -------- |
| 1 | `effect` (dependência indireta do Prisma) com ReDoS conhecido | Alta | `pnpm.overrides` para `effect ^3.22.1` (instalada 3.22.5). |
| 2 | Mensagem do WebSocket aceitava até 1 MB | Média | `maxPayload` de 16 KB no gateway. |
| 3 | Nada impedia uma rota nova sem `ZodValidationPipe` | Baixa | Teste de arquitetura que varre os controllers e exige o pipe em todo `@Body`, `@Query` e `@Param`. |
| 4 | Sem monitoramento de dependências | Baixa | Dependabot nos três repositórios (npm semanal, Actions mensal). |
| 5 | Chamada à Expo Push sem tempo limite (um serviço lento prenderia o worker) | Baixa | `AbortSignal.timeout` de 10 s; a falha vira indisponível e o outbox tenta de novo. |

Sem achado na varredura de segredos (só `.env.example` com valores de exemplo) nem nos fronts: no web o access token fica em memória e o refresh em cookie `HttpOnly`; no mobile o refresh fica no `expo-secure-store`; não há `innerHTML`/`dangerouslySetInnerHTML` com dado do usuário, e o único link externo usa `rel="noreferrer noopener"`.

## 5. Riscos aceitos

| Risco | Motivo |
| ----- | ------ |
| `minimatch` (moderada) via ESLint/typescript-eslint nos três repositórios | Só ferramenta de desenvolvimento, não vai para o build; entra quando a cadeia do ESLint atualizar. |
| `glob` (moderada) via Jest e ferramentas do Expo no mobile | Idem: só desenvolvimento e build local. |
| Limite de taxa em memória por instância | Com uma instância no beta é suficiente; com mais de uma, mover o armazenamento do limitador para o Postgres ou Redis. |

## 6. Próxima revisão

Antes da abertura pública, ou quando entrar integração nova com terceiros. Rodar de novo a matriz (já no CI), o `pnpm audit` e esta lista.
