# Especificação da API - Endpoints e Contratos - FitTrack Pro

Nov 12, 2026 · @João Lucas Pereira Ramalho

## 1. Visão geral do projeto

O **FitTrack Pro** é uma plataforma de prescrição, execução e acompanhamento de treinos de força e hipertrofia. O treinador prescreve no **painel web**, o aluno executa no **app mobile** (inclusive sem internet) e cada sessão finalizada alimenta, pela mesma API, os gráficos de evolução, o painel do treinador e a gamificação. Este documento define **todos os endpoints da API REST (`fittrack-api`) e o formato de cada resposta**, para que web e mobile sejam desenvolvidos contra o mesmo contrato. Ele deriva da ERS e do ADR v2; onde a ERS era omissa, a decisão tomada está marcada como **Decisão** e pode ser revista.

Rotas marcadas com **Fora da 1.0** estão previstas, mas não foram implementadas na versão 1.0 (o `openapi.json` da release é o que vale); a lista com o motivo está em `docs/beta/backlog-pos-beta.md`, seção 3.

### Atores

| Ator | Plataforma | O que faz na API |
| --- | --- | --- |
| Treinador (`TRAINER`) | Web | Gerencia alunos, convites, biblioteca, fichas, templates; audita execuções; vê dashboard, gamificação da carteira, chat e arquivos. Só acessa alunos vinculados a ele |
| Aluno vinculado (`STUDENT`) | Mobile | Executa a ficha do treinador, registra séries, vê evolução e badges, conversa com o treinador |
| Aluno autônomo (`STUDENT` sem vínculo) | Mobile | Monta e executa a própria ficha (RN04); gamificação igual à do vinculado |
| Sistema (jobs) | Backend | Fechamento semanal, recálculo tardio, push, encerramento de sessão inativa. Não tem endpoint público |

O papel vem do token. Aluno vinculado ou autônomo não é um papel: é o estado de ter ou não um vínculo ativo.

### Módulos de negócio

| Módulo | Cobre | Requisitos da ERS |
| --- | --- | --- |
| Identidade | Cadastro, login, SSO, verificação de e-mail, recuperação, perfil, preferências, dispositivos, LGPD | RF-M01, RF-M02, RF-W01, RNF05 |
| Vínculos | Convites, aceite, encerramento | RF-M03, RF-W03 |
| Alunos | Carteira, perfil em abas, anotações, anamnese, medidas corporais | RF-W02, RF-W12, RF-W13, RF-W14 |
| Biblioteca | Exercícios base e personalizados, alternativas, mídia | RF-W08, RF-W09, RF-M10 |
| Prescrição | Mesociclos, sessões prescritas, templates, agrupamentos | RF-W04 a RF-W07, RF-M04, RF-M13 |
| Execução | Sessões executadas, séries, sincronização offline | RF-M05 a RF-M11, RNF02 |
| Evolução | Volume, carga, 1RM, histórico, timeline, auditoria, dashboard | RF-M12, RF-W10, RF-W11, RN03 |
| Gamificação | Dias válidos, semanas, sequência, badges | RF-G01 a RF-G12, RN06 a RN12 |
| Comunicação | Chat, notificações, arquivos | RF-M14, RF-M15, RF-W15 |

### Regras de negócio que moldam os contratos

- **RN05:** a sessão executada aponta para a sessão prescrita por chave estrangeira e nunca copia a ficha. Por isso as respostas de execução trazem `prescribedSessionId` e `prescribedItemId`, e editar uma ficha ativa cria um novo mesociclo (veja a seção 5).
- **RN06 a RN08 e RN11:** dia de treino, semana (segunda a domingo), meta de 5 dias e sequência usam o **fuso do aluno**. Por isso toda resposta de gamificação traz datas locais (`localDate`) além de instantes UTC.
- **RN09, RN12 e RNF06:** badges e sequência são só de leitura para qualquer cliente; **não existe endpoint que escreva** gamificação. A única escrita relacionada é a confirmação de carga suspeita (seção 8).
- **RN03:** o 1RM só aparece com no mínimo 3 execuções válidas nas últimas 4 semanas (Epley, melhor série de até 10 repetições). Sem dados suficientes a API devolve `oneRmKg: null` e `reason: "INSUFFICIENT_DATA"`, e o cliente mostra um estado vazio.
- **RN02:** encerrar vínculo nunca apaga histórico do aluno.
- **Cargas sempre em kg** na API. A unidade de exibição (kg ou lbs) é preferência do usuário e a conversão é feita no cliente (1 lb = 0,4536 kg).

### Fora do escopo desta versão

Pagamentos, ranking entre alunos, pausa de sequência, concessão manual de badges, wearables e plano alimentar (ERS, seção 10).

## 2. Convenções da API

Todas as regras desta seção valem para todos os endpoints. Os exemplos das seções seguintes omitem o que é repetido aqui.

| Tema | Convenção |
| --- | --- |
| Base | `https://api.<domínio>/v1`. WebSocket em `wss://api.<domínio>/v1/ws` |
| Formato | JSON em UTF-8, nomes de campo em `camelCase`, `Content-Type: application/json` (exceto envio direto de arquivos ao armazenamento) |
| Identificadores | UUID (string). Recursos criados offline usam UUID v7 gerado no cliente |
| Instantes | ISO 8601 em UTC com `Z`, ex.: `"2026-11-12T14:03:22Z"` |
| Dias e semanas | `localDate` no formato `YYYY-MM-DD`, sempre no fuso do aluno; `weekStart` é a segunda-feira (`localDate`) |
| Carga | Número em kg com até 2 casas (`82.5`). Repetições inteiras |
| Durações | Segundos inteiros (`durationSeconds`, `restSeconds`) |
| Autenticação | `Authorization: Bearer <accessToken>`. Endpoints públicos estão marcados |
| Cabeçalhos do cliente | `X-Client: web` ou `mobile`; `X-App-Version: 1.4.2` (obrigatório no mobile); `Accept-Language: pt-BR` |
| Idempotência | `Idempotency-Key: <uuid>` em todo `POST` que cria algo fora da sincronização. Repetir a mesma chave com o mesmo corpo devolve a resposta original; com corpo diferente devolve `409 IDEMPOTENCY_CONFLICT` |
| Sincronização offline | Usa `clientMutationId` por mutação (seção 6) em vez do cabeçalho |
| Rastreio | Toda resposta traz o cabeçalho `X-Request-Id`; o mesmo valor vai em `error.traceId` |

### Envelopes de resposta

**Objeto único:**

```json
{ "data": { "id": "0193...", "name": "Carlos" } }
```

**Lista paginada** (paginação por cursor; padrão `limit=20`, máximo 100):

```json
{
  "data": [ { "id": "0193..." } ],
  "page": { "limit": 20, "nextCursor": "eyJ0IjoiMjAy...", "hasMore": true }
}
```

Para a próxima página, envie `?cursor=<nextCursor>`. O cursor é opaco: o cliente nunca o interpreta. Cursor evita saltos e repetições quando entram sessões novas no meio da leitura e mantém a timeline abaixo de 1000 ms (RNF04).

**Sem conteúdo:** `204` sem corpo (exclusões, marcar como lido).

### Formato de erro

Toda falha usa o mesmo formato. O campo `code` é estável e é o que o cliente usa na lógica; `message` é texto para depuração (a interface usa seus próprios textos, em português).

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Dados inválidos.",
    "details": [
      { "field": "sets[0].reps", "rule": "max", "message": "Deve ser no máximo 100." }
    ],
    "traceId": "7f3c0b9e-..."
  }
}
```

O catálogo completo de códigos está na seção 10. Não há `details` quando não se aplica.

### Códigos HTTP

| Código | Uso |
| --- | --- |
| 200 | Leitura ou atualização com corpo |
| 201 | Criação; traz `Location` e o recurso criado |
| 202 | Aceito para processamento assíncrono (exportação de dados) |
| 204 | Sem conteúdo |
| 400 | Requisição malformada (JSON inválido) |
| 401 | Não autenticado ou token expirado |
| 403 | Autenticado sem permissão |
| 404 | Não encontrado. Também usado quando o recurso pertence a outro treinador, para não revelar que existe |
| 409 | Conflito de estado |
| 410 | Convite expirado ou revogado |
| 413 / 415 | Arquivo grande demais / tipo não aceito |
| 422 | Falha de validação de regra |
| 423 | Conta bloqueada temporariamente |
| 426 | Versão do app abaixo da mínima suportada |
| 429 | Limite de requisições; traz `Retry-After` |
| 5xx | Erro do servidor; o cliente tenta de novo com espera crescente |

### Tokens e sessão

- **Token de acesso:** JWT de curta duração (15 minutos, `ACCESS_TOKEN_TTL_SECONDS`), assinado com EdDSA (Ed25519), com `sub`, `role`, `iss`, `aud`, `iat`, `exp` e `jti`. O servidor só aceita `alg: EdDSA` (o `alg` do cabeçalho nunca escolhe a validação) e exige todos esses campos. Vai no cabeçalho `Authorization: Bearer <token>` de toda rota que não é pública; ausente ou inválido responde `401 UNAUTHENTICATED`, vencido responde `401 TOKEN_EXPIRED` (o cliente chama `/auth/refresh` e repete).
- **Refresh:** token opaco e rotativo. No **mobile** vai no corpo e fica no armazenamento seguro do aparelho. Na **web** vai em cookie `HttpOnly; Secure; SameSite` e não aparece no corpo. Reutilizar um refresh já usado derruba toda a família de tokens.
- A sessão web do treinador expira por inatividade em 12 horas (RF-W01).
- **Web, cookie e CSRF:** com `X-Client: web`, o login e o refresh devolvem o refresh no cookie `ft_refresh` (`HttpOnly; Secure; SameSite=None; Path=/v1/auth; Max-Age=43200`) e nunca no corpo. O painel chama `POST /auth/refresh` sem corpo, com `credentials: "include"` e o cabeçalho `X-CSRF-Protection: 1`; sem esse cabeçalho, ou com `Origin` diferente da do painel (`WEB_APP_URL`), a API responde `403 FORBIDDEN` sem consumir o refresh. Outro site não consegue mandar o cabeçalho, porque o preflight do CORS só libera a origem do painel. Refresh recusado, `logout` e `logout-all` apagam o cookie.
- **CORS:** só a origem do painel, com credenciais; o navegador pode ler `X-Request-Id` e `Retry-After` da resposta. O app mobile não passa por CORS.

### Versão mínima do app

O app manda `X-Client: mobile`, `X-App-Version` (`1.4.0`) e `X-Platform` (`ANDROID` ou `IOS`). Se a versão estiver abaixo da mínima da plataforma (`minAppVersionAndroid`, `minAppVersionIos`; sem `X-Platform`, vale `minAppVersion`), a API responde `426 UPDATE_REQUIRED` com `error.details[0]` = `{ "minVersion": "1.3.0", "updateUrl": "https://..." }` (`updateUrl` é o link de atualização da plataforma, ou `null`). O app mostra a tela de atualização; a execução offline continua. Ficam de fora as rotas públicas (login, cadastro, convites, `GET /config`, `GET /health`), para o app desatualizado conseguir entrar e checar a versão, e quem não manda `X-Client: mobile` (o painel web). Os valores vêm de `system_settings` e valem em até um minuto depois de alterados.

### Rate limiting

`429 RATE_LIMITED` com o cabeçalho `Retry-After` e `details[0].retryAfterSeconds` (segundos). Os limites contam por IP e por rota:

| Rotas | Limite |
| --- | --- |
| Qualquer rota (padrão) | 100 por minuto |
| `POST /auth/login` | 10 por minuto |
| `POST /auth/register/*`, `/auth/resend-verification`, `/auth/forgot-password` | 5 a cada 15 minutos |
| `POST /auth/verify-email`, `/auth/reset-password` | 10 a cada 15 minutos |
| `POST /invites` | 20 por hora |
| `POST /invites/accept` | 10 a cada 15 minutos |
| `GET /invites/resolve` | 20 a cada 15 minutos |
| `GET /health`, `/health/ready` | sem limite (monitores) |

Além disso, o login bloqueia a conta por 15 minutos após 5 falhas seguidas (`423 ACCOUNT_LOCKED`).

### Cabeçalhos e limites da requisição

Toda resposta sai com `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Strict-Transport-Security`, `Cross-Origin-Resource-Policy: same-origin` e `Cache-Control: no-store`. Corpo acima de 1 MiB responde `413 PAYLOAD_TOO_LARGE`; arquivos não passam pela API (URL assinada, seção 9).

## 3. Autenticação e identidade

Módulo **Identidade**. Requisitos: RF-M01, RF-M02, RF-W01, RNF05.

| Método | Caminho | Quem | Descrição |
| --- | --- | --- | --- |
| POST | `/auth/register/student` | Público | Cadastro de aluno por e-mail e senha |
| POST | `/auth/register/trainer` | Público | Cadastro de treinador (com CREF) |
| POST | `/auth/sso/google` e `/auth/sso/apple` | Público | Entrada com Google ou Apple (aluno) a partir do `idToken` **Fora da 1.0.** |
| POST | `/auth/verify-email` | Público | Confirma o e-mail com o token do link |
| POST | `/auth/resend-verification` | Público | Reenvia o link de verificação |
| POST | `/auth/login` | Público | Login; devolve tokens e usuário |
| POST | `/auth/refresh` | Público | Troca refresh por novo par de tokens |
| POST | `/auth/logout` | Logado | Encerra a sessão atual (o refresh dela deixa de valer) |
| POST | `/auth/logout-all` | Logado | Encerra todas as sessões do usuário |
| GET | `/auth/sessions` | Logado | Sessões de login abertas (aparelhos e navegadores), com a atual marcada |
| DELETE | `/auth/sessions/{sessionId}` | Logado | Encerra uma sessão do próprio usuário (`404` se não for dele) |
| POST | `/auth/forgot-password` | Público | Envia link de redefinição (válido por 1 hora, uso único) |
| POST | `/auth/reset-password` | Público | Redefine a senha com o token |
| GET | `/me` | Logado | Usuário atual com perfil e estado do vínculo |
| PATCH | `/me` | Logado | Atualiza nome, fuso, unidade de carga |
| PATCH | `/me/student-profile` | Aluno | Nascimento, altura, objetivo, nível **Fora da 1.0.** |
| PATCH | `/me/trainer-profile` | Treinador | CREF e especialidades **Fora da 1.0.** |
| GET / PATCH | `/me/preferences` | Logado | Tipos de notificação ligados, horário do lembrete |
| POST | `/me/body-measurements` | Aluno | Registra peso e medidas (cria registro datado) |
| GET | `/me/body-measurements` | Aluno | Histórico de peso e medidas, paginado |
| POST | `/me/devices` | Logado | Registra o token de push do aparelho |
| DELETE | `/me/devices/{deviceId}` | Logado | Remove o aparelho (logout ou token inválido) |
| GET | `/me/data-export` | Logado | Última exportação pedida, com link de download quando pronta |
| GET | `/me/consents` | Logado | Consentimentos, versões vigentes dos termos e da política e o que falta aceitar de novo |
| POST | `/me/consents` | Logado | Aceita a versão vigente de um documento |
| DELETE | `/me/consents/{type}` | Logado | Retira o consentimento de dados de saúde ou de comunicação |
| POST | `/me/data-export` | Logado | Pede exportação dos dados (LGPD); responde `202` |
| DELETE | `/me` | Logado | Pede a exclusão da conta (LGPD); apaga depois do prazo de arrependimento |
| GET | `/me/deletion` | Logado | Exclusão agendada, se houver |
| DELETE | `/me/deletion` | Logado | Cancela a exclusão dentro do prazo |
| GET | `/config` | Público | Configuração: meta semanal, limiares, versão mínima |
| GET | `/health` | Público | Saúde do serviço (para monitoramento) |

**Regras de validação:** senha com no mínimo 8 e no máximo 128 caracteres, com letra e número; e-mail único, comparado sem diferenciar maiúsculas (`409 EMAIL_ALREADY_EXISTS`); `timezone` precisa ser um nome IANA válido (`America/Sao_Paulo`). Credencial inválida devolve sempre `401 INVALID_CREDENTIALS`, sem revelar se o e-mail existe. `forgot-password` responde `204` mesmo para e-mail inexistente.

### `POST /auth/register/student`

```json
{
  "name": "Carlos Eduardo",
  "email": "carlos@exemplo.com",
  "password": "Senha1234",
  "birthDate": "1998-04-02",
  "timezone": "America/Sao_Paulo",
  "loadUnit": "KG",
  "acceptedTerms": true,
  "inviteToken": "opcional: token do link do convite"
}
```

`birthDate` (`AAAA-MM-DD`, no passado) é opcional. Com `inviteToken`, a conta já nasce vinculada ao treinador do convite, na mesma transação; convite inexistente, vencido, revogado ou usado recusa o cadastro inteiro com o erro do convite (`404`, `410 INVITE_EXPIRED`, `410 INVITE_REVOKED`, `409 INVITE_USED`) e nenhuma conta é criada. Sem convite, o aluno é autônomo e pode aceitar um convite depois. `acceptedTerms` precisa ser `true`: o servidor registra o consentimento dos termos de uso e da política de privacidade (LGPD) nas versões vigentes, lidas de `system_settings` (`termsOfUseVersion`, `privacyPolicyVersion`). `loadUnit` é `KG` ou `LBS` (padrão `KG`).

Resposta `201`: `{ "data": { "userId": "0193...", "name": "Carlos Eduardo", "email": "carlos@exemplo.com", "role": "STUDENT", "emailVerified": false, "emailVerificationSent": true, "link": null } }`. Com convite, `link` traz `id`, `status: "ACTIVE"`, `startedAt` e `trainer` (`id`, `name`, `cref`, `specialties`). O uso completo exige e-mail confirmado (`403 EMAIL_NOT_VERIFIED` antes disso).

### `POST /auth/register/trainer`

Corpo igual ao do aluno, mais `"cref": "123456-G/SP"` e `"specialties": ["Hipertrofia", "Força"]`; sem `birthDate`. O CREF segue o formato número, categoria (`G` ou `P`) e UF (`123456-G/SP`), guardado em maiúsculas; `specialties` aceita até 10 itens de até 60 caracteres, sem repetição.

Resposta `201`:

```json
{
  "data": {
    "userId": "0193...",
    "name": "João Silva",
    "email": "joao@exemplo.com",
    "role": "TRAINER",
    "emailVerified": false,
    "emailVerificationSent": true,
    "trainerProfile": { "cref": "123456-G/SP", "specialties": ["Hipertrofia", "Força"] }
  }
}
```

O cadastro envia o link de verificação por e-mail; `emailVerificationSent` é `false` só se o envio falhar (a conta fica criada e o usuário pede outro link em `resend-verification`). Os tokens de sessão não vêm no cadastro: o cliente chama `POST /auth/login`.

### `POST /auth/login`

```json
{ "email": "carlos@exemplo.com", "password": "Senha1234" }
```

Resposta `200` (mobile; na web o `refreshToken` não aparece no corpo e vai em cookie):

```json
{
  "data": {
    "accessToken": "eyJhbGciOi...",
    "expiresIn": 900,
    "refreshToken": "rt_9f2c...",
    "user": {
      "id": "0193a1...",
      "name": "Carlos Eduardo",
      "email": "carlos@exemplo.com",
      "role": "STUDENT",
      "timezone": "America/Sao_Paulo",
      "loadUnit": "KG",
      "emailVerified": true
    }
  }
}
```

E-mail é comparado sem diferenciar maiúsculas. E-mail inexistente e senha errada respondem o mesmo `401 INVALID_CREDENTIALS`, com o mesmo custo de tempo. A falha que completa `loginMaxFailedAttempts` (5) seguidas já responde `423 ACCOUNT_LOCKED` com `details[0].retryAfterSeconds`; durante o bloqueio de `loginLockoutMinutes` (15) até a senha certa recebe `423`. Os dois limites vêm de `system_settings`. Login certo zera o contador, e o fim do bloqueio devolve todas as tentativas.

`X-Client: web` abre a sessão com o prazo da web; sem o cabeçalho, vale o do mobile.

### Verificação de e-mail e redefinição de senha

Os links chegam por e-mail e abrem o painel web (`<WEB_APP_URL>/verificar-email?token=...` e `<WEB_APP_URL>/redefinir-senha?token=...`); a página chama a API com o `token` da URL. Cada token é de uso único, só o hash fica guardado, e pedir um link novo anula o anterior da mesma finalidade. Token inexistente, vencido ou já usado responde sempre `410 LINK_TOKEN_INVALID`, sem dizer qual dos casos.

| Rota | Corpo | Resposta |
| --- | --- | --- |
| `POST /auth/verify-email` | `{ "token": "..." }` | `204`; link válido por 24 horas |
| `POST /auth/resend-verification` | `{ "email": "..." }` | sempre `204`; envia só para conta ativa ainda não verificada |
| `POST /auth/forgot-password` | `{ "email": "..." }` | sempre `204`; link válido por 1 hora |
| `POST /auth/reset-password` | `{ "token": "...", "password": "..." }` | `204`; a senha segue as regras do cadastro (`422` sem consumir o link) |

Redefinir a senha encerra todas as sessões abertas (o refresh delas deixa de valer), anula os outros links de redefinição, tira o bloqueio de login e marca o e-mail como verificado, já que o usuário provou que o controla.

### `POST /auth/refresh`

Corpo (mobile): `{ "refreshToken": "rt_9f2c..." }`. Na web, sem corpo (cookie + cabeçalho anti-CSRF). Resposta igual à do login, sem `user`, com um refresh novo: o usado deixa de valer (rotação).

Cada login abre uma sessão, que é a família dos refresh emitidos a partir dela. Refresh já usado: `401 REFRESH_REUSED` e a sessão inteira é revogada (inclusive o refresh legítimo mais novo), sem afetar as outras sessões do usuário. Refresh desconhecido, vencido ou de sessão encerrada: `401 UNAUTHENTICATED`. A sessão vence por inatividade: 12 horas na web (RF-W01) e 30 dias no mobile, renovados a cada refresh. `logout`, `logout-all` e a redefinição de senha encerram sessões na hora; o access token já emitido continua válido até o `exp` (no máximo 15 minutos).

### `GET /me`

```json
{
  "data": {
    "id": "0193a1...",
    "name": "Carlos Eduardo",
    "email": "carlos@exemplo.com",
    "role": "STUDENT",
    "timezone": "America/Sao_Paulo",
    "loadUnit": "KG",
    "studentProfile": { "birthDate": "1998-04-02", "heightCm": 178, "goal": "Hipertrofia", "level": "INTERMEDIATE" },
    "trainerProfile": null,
    "link": {
      "status": "ACTIVE",
      "trainer": { "id": "0192f0...", "name": "João Silva", "cref": "123456-G/SP", "specialties": ["Hipertrofia", "Força"] }
    },
    "unreadNotifications": 3
  }
}
```

Para aluno autônomo, `link` é `null`. Para treinador, `studentProfile` é `null` e `trainerProfile` traz `cref`, `specialties` e `plan` (ex.: `"PRO"`, informativo, sem limite de alunos, RN01).

### `POST /me/body-measurements`

```json
{ "measuredAt": "2026-11-12T08:00:00Z", "weightKg": 82.4, "bodyFatPercent": 14.5, "waistCm": 84, "armCm": 38, "thighCm": 60 }
```

Somente `measuredAt` e `weightKg` são obrigatórios. Resposta `201` com o registro criado (`id` mais os mesmos campos). Faixas válidas: peso 20 a 400 kg; gordura 2 a 70%. `measuredAt` não pode estar no futuro (tolerância de 5 minutos para o relógio do aparelho). `GET /me/body-measurements` lista as do aluno, mais recentes primeiro, por cursor, com período opcional (`from`, `to`); `DELETE /me/body-measurements/{id}` apaga uma (de outro aluno é `404`). `GET /students/{id}/body-measurements` é a mesma lista para o treinador vinculado, e cada leitura entra no registro de acessos do aluno (`resource: "BODY_MEASUREMENTS"`).

### `POST /me/devices` e `DELETE /me/devices/{deviceId}`

Registro: `{ "pushToken": "ExponentPushToken[...]", "platform": "ANDROID", "appVersion": "1.4.0" }` (token do serviço de push do Expo; `platform` é `ANDROID` ou `IOS`; versão `1.2.3`). Responde `201` com `{ id, platform, appVersion, createdAt, lastSeenAt }`; o token nunca volta na resposta. O token é único: registrar de novo só atualiza versão e último uso, e se outra conta entrar no mesmo aparelho o token passa para ela. `DELETE` responde `204`; aparelho de outra conta é `404`. Tokens que o provedor de push recusa como inválidos são apagados pelo servidor.

### Consentimentos (`/me/consents`)

Tipos: `TERMS_OF_USE` (versão `termsOfUseVersion`), `PRIVACY_POLICY`, `HEALTH_DATA` e `COMMUNICATION` (os três pela versão `privacyPolicyVersion`, que descreve esses tratamentos). As versões vigentes ficam em `system_settings`; cada aceite é uma linha nova com a versão e a data, e retirar o consentimento só marca `revokedAt`, então o histórico nunca é reescrito.

`GET /me/consents` responde:

```json
{
  "data": {
    "termsOfUseVersion": "2026-12-01",
    "privacyPolicyVersion": "2026-11-01",
    "pending": ["TERMS_OF_USE"],
    "consents": [
      { "type": "TERMS_OF_USE", "granted": true, "version": "2026-11-01", "grantedAt": "2026-11-02T13:00:00Z" },
      { "type": "PRIVACY_POLICY", "granted": true, "version": "2026-11-01", "grantedAt": "2026-11-02T13:00:00Z" },
      { "type": "HEALTH_DATA", "granted": false, "version": null, "grantedAt": null },
      { "type": "COMMUNICATION", "granted": false, "version": null, "grantedAt": null }
    ],
    "history": [
      { "type": "TERMS_OF_USE", "version": "2026-11-01", "grantedAt": "2026-11-02T13:00:00Z", "revokedAt": null }
    ]
  }
}
```

`pending` lista termos e política sem aceite na versão vigente: com ele não vazio, os clientes bloqueiam a navegação numa tela de reaceite até o usuário aceitar (`POST` para cada item). O treinador não tem `HEALTH_DATA` na lista. `history` vem do mais recente para o mais antigo.

`POST /me/consents` com `{ "type": "TERMS_OF_USE", "version": "2026-12-01" }` registra o aceite e responde `200` com o mesmo corpo do `GET`. `version` é a que o cliente mostrou: se não for a vigente, `409 CONSENT_VERSION_OUTDATED` com `details[0].currentVersion` (o cliente recarrega o texto). Aceitar de novo a versão já aceita não cria linha. `HEALTH_DATA` só para aluno (`422` no campo `type` para treinador); o primeiro `PUT /me/anamnesis` continua registrando esse aceite junto com a anamnese.

`DELETE /me/consents/{type}` retira `HEALTH_DATA` ou `COMMUNICATION` e responde `200` com o estado. Termos de uso e política só deixam de valer com a exclusão da conta (`409 CONSENT_NOT_REVOCABLE`). Sem `HEALTH_DATA` ativo, o próximo `PUT /me/anamnesis` pede o aceite de novo; os dados já gravados seguem a política de retenção. `COMMUNICATION` cobre e-mails que não são de serviço (novidades, pesquisas); e-mails de conta (verificação, senha, exportação, exclusão) não dependem dele.

### Exportação dos dados (`/me/data-export`)

`POST /me/data-export` com `{ "password": "..." }` (a senha atual confirma que é o titular, agora; errada é `422` no campo `password`) responde `202` com o pedido:

```json
{
  "data": {
    "id": "0193f...",
    "status": "PENDING",
    "requestedAt": "2026-11-23T12:00:00Z",
    "completedAt": null,
    "expiresAt": null,
    "downloadUrl": null,
    "sizeBytes": null
  }
}
```

O arquivo é montado no worker: um JSON (`formato: "fittrack-dados-pessoais"`, `versao: 1`) com uma seção por área (`conta`, `vinculos`, `saude`, `fichas`, `treinos`, `conquistas`, `mensagens`, `notificacoes`, `arquivos`, `exercicios`, `feedback`), só com o que é do titular: as anotações do treinador, o e-mail de convidados e as mensagens escritas pelo outro lado ficam de fora, e nada secreto (hash de senha, tokens) entra. Pronto, o titular recebe um e-mail sem link de download, só com o caminho para a tela de Privacidade.

`GET /me/data-export` devolve o último pedido (ou `null`). Com `status: "READY"`, `downloadUrl` é uma URL assinada que vale 15 minutos, gerada a cada chamada; o arquivo fica disponível por `dataExportRetentionDays` (7) dias e depois o status passa a `EXPIRED`. Uma exportação por `dataExportCooldownHours` (24) horas: antes disso, `429 DATA_EXPORT_TOO_SOON` com `details[0].retryAfterSeconds`. Um pedido parado há mais de uma hora (o job falhou de vez) não segura o próximo. Os dois parâmetros vêm de `system_settings`; a rota tem o mesmo limite por IP do login.

### Exclusão da conta (`DELETE /me`)

`DELETE /me` com `{ "password": "..." }` (errada é `422` no campo `password`) responde `202` com `{ "requestedAt": "...", "scheduledFor": "..." }`. Na hora: todas as sessões são revogadas (`ACCOUNT_DELETED`; o access token já emitido vale até expirar, no máximo 15 minutos), os aparelhos saem da push e o titular recebe um e-mail com a data. Pedir de novo não adia o prazo. O prazo de arrependimento é `accountDeletionGraceDays` (7) dias, de `system_settings`.

Dentro do prazo, quem entrar de novo vê o pedido em `GET /me/deletion` (`{ requestedAt, scheduledFor }` ou `null`) e pode desistir com `DELETE /me/deletion` (`204`; sem pedido em aberto também responde `204`).

Passado o prazo, o job `account-deletion` (de hora em hora, no worker) apaga ou anonimiza, módulo a módulo: dados de saúde (anamnese, medidas, registro de leituras), anotações sobre o aluno ou escritas pelo treinador, arquivos enviados (do armazenamento também; a mídia de exercício do treinador fica, porque está nas fichas dos alunos), notificações, aparelhos, sessões e preferências; o texto e o anexo das mensagens do titular viram "Mensagem removida: a conta foi excluída." (as do outro lado ficam com ele); vínculos ativos são encerrados e convites pendentes cancelados; observações dos treinos saem, e os treinos, fichas e conquistas ficam presos à conta anonimizada, sem nada que identifique a pessoa. Por último, a conta vira `name: "Conta excluída"`, com e-mail inválido único, sem senha e com `deletedAt`: essa linha e os consentimentos dados são o registro mínimo de que a conta existiu e foi excluída. Uma etapa que falhar deixa a conta para a próxima rodada; todas podem repetir.

### `GET /me/preferences` e `PATCH /me/preferences`

```json
{
  "data": {
    "categories": { "newWorkout": true, "messages": true, "workoutReminder": true, "streakAtRisk": true, "achievements": true },
    "workoutReminder": { "time": "18:30", "weekdays": ["MON", "WED", "FRI"] },
    "quietHours": { "start": "22:00", "end": "08:00" },
    "messagePreview": true
  }
}
```

Horários em `HH:MM` no fuso do usuário. `PATCH` recebe as mesmas chaves, todas opcionais (inclusive dentro de `categories` e `workoutReminder`), e muda só o que veio. Quem nunca alterou nada recebe os padrões: tudo ligado, lembrete desligado (`time: null`) e o horário silencioso de `system_settings` (`quietHoursStartHour`, `quietHoursEndHour`). `quietHours: null` desliga o horário silencioso. As categorias valem só para a push: a notificação dentro do app é criada sempre. `newWorkout` cobre `NEW_MESOCYCLE`; `messages`, `TRAINER_MESSAGE` e `STUDENT_MESSAGE`; `workoutReminder`, `WORKOUT_REMINDER`; `streakAtRisk`, `STREAK_AT_RISK` e `STREAK_BROKEN`; `achievements`, `BADGE_UNLOCKED` e `WEEK_COMPLETED`. Com `messagePreview: false` a push de mensagem não mostra o texto. Horário inválido, dia repetido ou silêncio com início igual ao fim é `422` com o campo (ex.: `workoutReminder.time`).

### `GET /config`

```json
{
  "data": {
    "weeklyGoalDays": 5,
    "validDayMinCompletedSetsPercent": 50,
    "validDayMinDurationMinutes": 15,
    "sessionEditWindowHours": 24,
    "inviteExpiresInDays": 7,
    "minAppVersion": "1.0.0",
    "minAppVersionAndroid": "1.0.0",
    "minAppVersionIos": "1.0.0",
    "appUpdateUrlAndroid": null,
    "appUpdateUrlIos": null,
    "videoMaxDurationSeconds": 60,
    "videoMaxBytes": 104857600
  }
}
```

`videoMaxDurationSeconds` e `videoMaxBytes` são os limites dos vídeos de técnica (seção 9): o app grava com essa duração máxima.

Os três valores de gamificação vêm de configuração do sistema (ERS 5.1), não são fixos no código; o cliente os lê daqui apenas para exibir textos.

Rota pública, sem autenticação. Todos os campos vêm de `system_settings` e mudam sem deploy; parâmetros internos (limites do bloqueio de login, versões dos termos) não aparecem aqui.

## 4. Convites, vínculos, alunos e anamnese

Módulos **Vínculos** e **Alunos**. Requisitos: RF-M03, RF-W02, RF-W03, RF-W12 a RF-W14, RN02.

### Convites e vínculos

| Método | Caminho | Quem | Descrição |
| --- | --- | --- | --- |
| POST | `/invites` | Treinador | Cria convite (link, código e QR) |
| GET | `/invites?status=PENDING` | Treinador | Lista convites; filtro por status |
| POST | `/invites/{inviteId}/regenerate` | Treinador | "Gerar outro": invalida o anterior e cria novo **Fora da 1.0.** |
| DELETE | `/invites/{inviteId}` | Treinador | Revoga convite pendente |
| GET | `/invites/resolve?code=JS-7K2QX9` ou `?token=...` | Público | Mostra quem convidou, antes do cadastro ou do aceite |
| POST | `/invites/accept` | Aluno | Aceita e cria o vínculo |
| GET | `/me/trainer` | Aluno | Cartão do treinador atual (ou `null`) **Fora da 1.0.** |
| DELETE | `/me/link` | Aluno | Encerra o vínculo; histórico é mantido (`409 LINK_NOT_ACTIVE` sem vínculo ativo) |
| DELETE | `/students/{studentId}/link` | Treinador | Remove o aluno da carteira; histórico é mantido (`404` se o aluno não for dele) |

`POST /invites` aceita corpo vazio ou `{ "email": "carlos@exemplo.com" }`; com e-mail, o convite também é enviado por e-mail (link e código). Devolve `201`:

```json
{
  "data": {
    "id": "0193b2...",
    "code": "TJ-9812",
    "url": "https://fittrackpro.com/convite/joao-8a39df",
    "qrPayload": "https://fittrackpro.com/convite/joao-8a39df",
    "status": "PENDING",
    "expiresAt": "2026-11-19T14:03:22Z",
    "createdAt": "2026-11-12T14:03:22Z"
  }
}
```

O QR Code é desenhado pelo cliente a partir de `qrPayload` (a API não gera imagem). `status` é `PENDING`, `USED`, `EXPIRED` ou `REVOKED`; `EXPIRED` é um `PENDING` que passou de `inviteExpiresInDays` (7 dias, `system_settings`). O link é `<WEB_APP_URL>/convite/<token>`: o token tem 256 bits, vale uma vez e só o hash fica guardado, então `url` e `qrPayload` aparecem apenas na criação (para outro link, crie outro convite). O código tem as iniciais do treinador e 6 caracteres sem letras ambíguas (`JS-7K2QX9`); o aluno pode digitá-lo sem hífen e em minúsculas.

`GET /invites` é paginado por cursor, mais novos primeiro, com os mesmos campos sem `url` e `qrPayload`. `DELETE /invites/{inviteId}` responde `204`; repetir a revogação também responde `204`. Convite usado responde `409 INVITE_USED`, vencido `410 INVITE_EXPIRED`, e de outro treinador ou inexistente `404`. As três rotas são só para treinador (`403` para aluno).

`GET /invites/resolve` devolve `200` com os dados que o app mostra antes do aceite: `{ "data": { "inviteId": "...", "trainer": { "name": "João Silva", "cref": "123456-G/SP", "specialties": ["Hipertrofia"] } } }`. Rota pública (quem abre o link pode ainda não ter conta), com um entre `token` e `code`; nada além do id do convite e do cartão do treinador é exposto. Erros, todos no mesmo formato: `404 NOT_FOUND` (token ou código inexistente, ou treinador excluído), `410 INVITE_EXPIRED`, `410 INVITE_REVOKED`, `409 INVITE_USED`. Encerrar o vínculo responde `204` e mantém a linha como histórico (`ENDED`, com data e quem encerrou). Regra de propriedade: toda rota de treinador sobre um aluno exige vínculo ativo entre os dois; aluno de outro treinador, ex-aluno ou inexistente responde `404`, nunca `403`.

O aceite (`POST /invites/accept` com `{ "inviteId": "..." }`, só aluno) responde `201` com o vínculo (`id`, `status`, `startedAt`, `trainer`), ou `409 ALREADY_LINKED` se o aluno já tem treinador ativo (máximo um por vez, garantido por índice no banco); os mesmos erros do convite valem aqui. O convite é marcado como usado e o vínculo criado na mesma transação: de dois aceites simultâneos do mesmo convite, só um passa, e se o vínculo não puder ser criado o convite continua pendente.

### Carteira de alunos (treinador)

| Método | Caminho | Descrição |
| --- | --- | --- |
| GET | `/students` | Carteira. Filtros: `search`, `status` (`ACTIVE`, `ALERT`, `INACTIVE`), `sort` (`name`, `lastWorkoutAt`, `status`); padrão: alertas primeiro |
| GET | `/students/{studentId}` | Visão geral do aluno |
| GET, POST | `/students/{studentId}/notes` | Anotações privadas do treinador, datadas, mais recentes primeiro (`{ "content" }`; o aluno nunca vê) |
| PATCH, DELETE | `/students/{studentId}/notes/{noteId}` | Edita ou apaga uma anotação (só o treinador autor) |
| GET | `/students/{studentId}/body-measurements` | Peso e medidas do aluno |

Item de `GET /students` (lista paginada por cursor):

```json
{
  "id": "0193c4...",
  "name": "Carlos Eduardo",
  "goal": "Hipertrofia",
  "lastWorkoutAt": "2026-11-10T21:15:00Z",
  "daysSinceLastWorkout": 2,
  "status": "ACTIVE",
  "statusReason": null,
  "currentStreak": 12
}
```

**Sprint 3 (provisório, substituído na Sprint 6):** até a execução de treinos existir, o item de `GET /students` é `{ id, name, avatarUrl, goal, status, lastAccessAt, linkedSince }`; `status` é só `ACTIVE` ou `INACTIVE` (derivado do vínculo e do último acesso) e `sort` aceita `name` (padrão) e `lastAccessAt` (mais recente primeiro; quem nunca entrou fica no fim). A busca ignora maiúsculas e acentos. O status provisório (`student-status.ts`) é `ACTIVE` com vínculo ativo e acesso ao app nos últimos `studentInactiveAfterDays` dias (7, em `system_settings`; para quem acabou de se vincular, conta a partir do vínculo), e `INACTIVE` caso contrário. Com `status=INACTIVE`, a lista também traz os alunos cujo vínculo com o treinador terminou nos últimos `endedLinksVisibleDays` dias (90), com `linkStatus: "ENDED"` e `linkEndedAt`; o perfil deles não abre (`404`), porque os dados de saúde só valem com vínculo ativo. Cada item traz `linkStatus` e `linkEndedAt` (`null` no vínculo ativo). A lista junta vínculos e perfis pelas APIs públicas de `linking` e `identity` e pagina em memória, o que basta para carteiras de algumas centenas de alunos.

`status` segue a ERS: `ACTIVE` treinou nos últimos 3 dias; `ALERT` de 4 a 6 dias sem treinar ou RPE 9 ou 10 nos últimos 7 dias (`statusReason`: `"HIGH_RPE"` ou `"NO_WORKOUT_4_6_DAYS"`); `INACTIVE` com 7 dias ou mais (`"NO_WORKOUT_7_DAYS"`) ou com vínculo encerrado (`"LINK_ENDED"`). O servidor calcula o status; o cliente só mostra cor e texto.

**Sprint 6 (definitivo):** o status deixa de usar o último acesso e passa a ser a regra acima, uma função só (`students/student-status.ts`) usada na carteira, no perfil (`GET /students/{id}`) e no alerta de inatividade do `GET /dashboard`. Os dias são de calendário no fuso do aluno e, para quem nunca treinou, contam a partir do vínculo. Os limites ficam em `system_settings`: `studentActiveMaxDays` (3), `studentInactiveAfterDays` (7) e `highRpeAlertDays` (7). Cada item da carteira e o perfil trazem `status`, `statusReason` e `lastWorkoutAt`. `status` no filtro aceita `ACTIVE`, `ALERT` e `INACTIVE`; `sort` aceita `name` (padrão), `lastAccessAt`, `lastWorkoutAt` (mais recente primeiro) e `status` (alertas, depois inativos, depois ativos, por nome).

`GET /students/{id}` (aba Visão Geral):

```json
{
  "data": {
    "id": "0193c4...",
    "name": "Carlos Eduardo",
    "age": 28,
    "heightCm": 178,
    "latestWeightKg": 82.4,
    "goal": "Hipertrofia",
    "level": "INTERMEDIATE",
    "status": "ACTIVE",
    "link": { "since": "2026-08-03" },
    "weekFrequency": { "weekStart": "2026-11-09", "trainedDays": 3, "goalDays": 5 },
    "monthFrequency": { "month": "2026-11", "trainedDays": 9 },
    "recentActivities": [
      { "sessionId": "0193d5...", "workoutName": "Treino A", "finishedAt": "2026-11-10T21:15:00Z", "volumeKg": 5200 }
    ],
    "privateNotes": "Prefere treinar à noite.",
    "activeMesocycle": { "id": "0193e6...", "name": "Hipertrofia 8 semanas", "endsOn": "2026-12-20" },
    "anamnesisSummary": { "hasAnamnesis": true, "painAlerts": ["Dor leve no ombro direito"], "updatedAt": "2026-08-05T10:00:00Z" },
    "gamification": { "currentStreak": 12, "bestStreak": 12, "completedWeeks": 18 }
  }
}
```

**Sprint 3 (provisório):** enquanto prescrição, execução e gamificação não existem, `GET /students/{id}` devolve `{ id, name, age, heightCm, goal, level, status, lastAccessAt, link: { since }, latestMeasurement: { weightKg, measuredAt } | null, anamnesisSummary: { hasAnamnesis, painAlerts, updatedAt }, activeMesocycle: null, lastSession: null }`. `goal` e `level` vêm do perfil ou, na falta, da anamnese. Como dores atuais e última medida são dados de saúde, cada consulta que os traz entra no registro de acessos do aluno. As anotações são uma lista datada (uma por registro), não um texto único com salvamento automático, como no protótipo.

O treinador que não é dono do vínculo recebe `404`, nunca `403`.

### Anamnese

Dados de saúde sensíveis: acesso apenas ao aluno e ao treinador vinculado (RNF05); toda leitura é registrada em auditoria. A leitura pelo treinador grava, na mesma transação, quem leu, de qual aluno, o quê e quando (`health_data_access_log`); treinador sem vínculo ativo recebe `404`. Item do registro: `{ "id", "reader": { "id", "name", "role" }, "resource": "ANAMNESIS", "readAt" }`.

| Método | Caminho | Quem | Descrição |
| --- | --- | --- | --- |
| GET | `/me/anamnesis` | Aluno | Anamnese atual |
| PUT | `/me/anamnesis` | Aluno | Preenche ou atualiza; gera nova versão |
| GET | `/students/{studentId}/anamnesis` | Treinador | Anamnese atual do aluno |
| PUT | `/students/{studentId}/anamnesis` | Treinador | Edita; guarda data e autor **Fora da 1.0.** |
| GET | `/students/{studentId}/anamnesis/versions` | Treinador | Histórico de versões (data e autor) **Fora da 1.0.** |
| GET | `/me/privacy/access-log` | Aluno | Quem leu os dados de saúde (anamnese, medidas), mais recentes primeiro, por cursor |

```json
{
  "data": {
    "updatedAt": "2026-08-05T10:00:00Z",
    "updatedBy": { "id": "0192f0...", "name": "João Silva", "role": "TRAINER" },
    "objective": { "goal": "Hipertrofia", "desiredFrequencyPerWeek": 5 },
    "experience": { "level": "INTERMEDIATE", "yearsTraining": 3 },
    "health": {
      "conditions": ["Hipertensão leve"],
      "surgeries": [],
      "familyHistory": ["Diabetes"],
      "currentPains": [ { "area": "Ombro direito", "description": "Dor leve ao supino", "severity": 3 } ]
    },
    "lifestyle": { "routine": "Trabalho sentado", "sleepHours": 7, "waterLitersPerDay": 2.5, "supplements": ["Creatina"] },
    "previousTraining": "Acompanhamento em outra academia até 2025."
  }
}
```

`currentPains` alimenta o destaque no topo da aba e no construtor de fichas (campo `painAlerts` na visão geral e em `GET /students/{id}/anamnesis`).

Além dos campos acima, `health` traz `injuries` (lesões), `medications` (medicamentos) e `restrictions` (restrições), pedidos pela ERS; `currentPains[].severity` vai de 0 a 10. Tudo é opcional por dentro, para o aluno salvar aos poucos (listas vazias e `null` quando faltam). A resposta inclui `version` (cada `PUT` cria a seguinte; nenhuma versão é alterada) e `painAlerts`. Antes de preencher, `GET /me/anamnesis` responde `{ "data": null }`.

**Consentimento de dados de saúde (LGPD, art. 11):** o primeiro `PUT /me/anamnesis` exige `"acceptedHealthDataTerms": true`, que registra o consentimento `HEALTH_DATA` na versão vigente da política de privacidade (`privacyPolicyVersion`) na mesma transação da anamnese. Sem consentimento ativo e sem o aceite, a resposta é `422` no campo `acceptedHealthDataTerms`.

## 5. Biblioteca de exercícios e prescrição de treinos

Módulos **Biblioteca** e **Prescrição**. Requisitos: RF-W04 a RF-W09, RF-M04, RF-M09, RF-M10, RF-M13, RN04, RN05, RN10.

### Biblioteca

| Método | Caminho | Quem | Descrição |
| --- | --- | --- | --- |
| GET | `/exercises` | Logado | Lista exercícios base e do próprio usuário. Filtros: `search`, `muscleGroup`, `equipment`, `scope` (`BASE`, `CUSTOM`, `ALL`), `cursor` |
| GET | `/exercises/{exerciseId}` | Logado | Detalhe com instruções, vídeo e alternativas |
| POST | `/exercises` | Treinador, aluno autônomo | Cria exercício personalizado |
| PATCH | `/exercises/{exerciseId}` | Dono | Edita personalizado (base é somente leitura) |
| DELETE | `/exercises/{exerciseId}` | Dono | Exclui; `409 EXERCISE_IN_USE` se estiver em ficha ativa |
| GET | `/exercises/{exerciseId}/alternatives` | Logado | Alternativas pré-aprovadas |
| PUT | `/exercises/{exerciseId}/alternatives` | Treinador | Define as alternativas aprovadas (`{ "exerciseIds": [...] }`) |
| GET | `/catalog/muscle-groups` | Logado | Lista de grupamentos (chave e rótulo) |
| GET | `/catalog/equipment` | Logado | Lista de equipamentos |

```json
{
  "id": "0193f7...",
  "name": "Supino reto com barra",
  "muscleGroup": { "key": "CHEST", "label": "Peito" },
  "equipment": { "key": "BARBELL", "label": "Barra" },
  "scope": "BASE",
  "thumbnailUrl": "https://cdn.../supino.jpg",
  "videoUrl": "https://www.youtube.com/watch?v=...",
  "mediaUrl": null,
  "instructions": ["Deite no banco...", "Desça a barra até o peito..."],
  "badgeKey": "BENCH_PRESS",
  "inUse": false
}
```

`scope` vale `BASE` (somente leitura) ou `CUSTOM` (mostra o selo "Personalizado" e as ações de editar e excluir). `badgeKey` só existe em exercícios base mapeados a badges de força (RN10). Na listagem, exercícios `CUSTOM` aparecem apenas ao dono; o detalhe (`GET /exercises/{id}`) também abre para os alunos com vínculo ativo com o dono, porque o exercício está na ficha deles. As alternativas do detalhe são as da base mais as aprovadas pelo treinador (o próprio, ou o treinador do aluno).

`mediaUrl` é a mídia enviada pelo módulo de arquivos, por URL assinada de leitura (válida por 1 hora); `mediaType` diz se é imagem ou vídeo e, quando é imagem, ela também vai em `thumbnailUrl`. `inUse` fica `false` até a prescrição existir (Sprint 4).

A busca (`search`) compara o nome sem diferenciar maiúsculas (`ILIKE`). Com ~80 exercícios base mais os personalizados de cada treinador, não há necessidade de extensão de busca textual; se a biblioteca crescer a ponto de a busca pesar, a opção é um índice `pg_trgm` em `lower(name)`. Também não há busca sem acentos (exigiria a extensão `unaccent`).

**`POST /exercises`:** `name` (obrigatório, único por dono; duplicado devolve `409 EXERCISE_NAME_TAKEN`), `muscleGroupKey`, `equipmentKey`, `instructions` (lista de textos), `videoUrl` (YouTube ou Vimeo) e `mediaFileId` (opcional; veja o envio de arquivos na seção 9). Imagem ou vídeo: JPG, PNG ou MP4, até 10 MB.

O corpo é estrito: campo desconhecido, como `badgeKey` (só exercício base tem, RN10), responde `422`. `mediaFileId` precisa ser um arquivo `EXERCISE_MEDIA` do próprio usuário já confirmado (`POST /files/{id}/complete`); senão, `422` no campo. Grupamento ou equipamento fora do catálogo também é `422` no campo. Aluno com treinador recebe `403` (ele usa os exercícios que o treinador prescreve); aluno autônomo cria os seus. `PATCH` aceita só os campos que mudam (`null` remove `videoUrl` ou `mediaFileId`); em exercício base responde `403 FORBIDDEN` (somente leitura) e em personalizado de outro dono, `404`. `DELETE` arquiva (exclusão lógica): o exercício some da biblioteca, mas as fichas antigas continuam apontando para ele.

**`PUT /exercises/{id}/alternatives`:** `{ "exerciseIds": [...] }`, lista ordenada (até 10, sem repetição) que substitui as alternativas aprovadas por esse treinador; as da base continuam. O exercício e cada alternativa precisam ser visíveis ao treinador (base ou dele): alvo invisível é `404`; alternativa invisível ou o próprio exercício na lista é `422` no item (`exerciseIds[1]`). Responde as alternativas do treinador na ordem enviada.

**Exclusão bloqueada:**

```json
{
  "error": {
    "code": "EXERCISE_IN_USE",
    "message": "Exercício em uso por fichas ativas.",
    "details": [ { "mesocycleId": "0193e6...", "mesocycleName": "Hipertrofia 8 semanas", "studentName": "Carlos Eduardo" } ],
    "traceId": "..."
  }
}
```

### Mesociclos (fichas)

Um **mesociclo** é a ficha: um conjunto de **sessões prescritas** (Treino A, B, C...) com itens. Estados: `DRAFT`, `ACTIVE`, `ARCHIVED`. **Decisão (RN05):** um mesociclo `ACTIVE` nunca é editado no lugar. Para alterar, o treinador faz `clone` (cria `DRAFT`), edita e ativa; a ativação arquiva o anterior. Assim, cada sessão executada continua apontando para exatamente o que foi prescrito na época.

| Método | Caminho | Quem | Descrição |
| --- | --- | --- | --- |
| GET | `/mesocycles?studentId=&status=` | Treinador | Lista (histórico de mesociclos do aluno); sem `studentId`, as próprias fichas do aluno autônomo |
| POST | `/mesocycles` | Treinador, aluno autônomo | Cria um `DRAFT` completo |
| GET | `/mesocycles/{id}` | Dono ou aluno da ficha | Detalhe completo, somente leitura se não for `DRAFT` |
| PUT | `/mesocycles/{id}` | Dono | Substitui o conteúdo de um `DRAFT` (rascunho/autosave) |
| DELETE | `/mesocycles/{id}` | Dono | Exclui um `DRAFT` |
| POST | `/mesocycles/{id}/activate` | Dono | Valida, arquiva a ativa anterior, ativa esta e notifica o aluno |
| POST | `/mesocycles/{id}/clone` | Dono | Cria novo `DRAFT` a partir de qualquer mesociclo |
| POST | `/mesocycles/{id}/archive` | Dono | Encerra a ficha ativa sem outra no lugar (o aluno fica sem treino ativo) |

`POST /mesocycles` e `PUT /mesocycles/{id}` usam o mesmo corpo:

```json
{
  "studentId": "0193c4...",
  "name": "Hipertrofia 8 semanas",
  "focus": "Hipertrofia",
  "startsOn": "2026-11-16",
  "endsOn": "2027-01-10",
  "sessions": [
    {
      "name": "Treino A",
      "subtitle": "Peito e tríceps",
      "order": 1,
      "items": [
        {
          "exerciseId": "0193f7...",
          "order": 1,
          "sets": 4,
          "repsMin": 8,
          "repsMax": 12,
          "restSeconds": 90,
          "cadence": "3010",
          "note": "Controle a descida.",
          "group": null
        },
        {
          "exerciseId": "0193f8...",
          "order": 2,
          "sets": 3,
          "repsMin": 10,
          "repsMax": 10,
          "restSeconds": 60,
          "cadence": null,
          "note": null,
          "group": { "key": "g1", "type": "SUPERSET" }
        }
      ]
    }
  ]
}
```

Para aluno autônomo, `studentId` é omitido (a ficha é dele). `group.key` liga itens consecutivos do mesmo bloco; `type` é `BISET`, `SUPERSET` ou `CIRCUIT`. Repetição fixa usa `repsMin == repsMax`.

**Validações (RF-W05):** `sets` 1 a 20; `repsMin <= repsMax`; `restSeconds` 0 a 600 (padrão 60); `cadence` com 4 caracteres, cada um de `0` a `9` ou `X`; `note` até 300 caracteres. A **ativação** exige ainda que nenhuma sessão esteja vazia (`422 VALIDATION_ERROR`). `DRAFT` aceita ficha incompleta.

Resposta de leitura (`GET /mesocycles/{id}`): o corpo acima mais `id`, `status`, `studentId`, `createdAt`, e em cada sessão e item o `id` gerado (`prescribedSessionId`, `prescribedItemId`) e o objeto `exercise` resumido (`id`, `name`, `thumbnailUrl`, `muscleGroup`, `equipment`) para a tela não precisar de uma chamada por exercício.

**Clonar (`POST /mesocycles/{id}/clone`):** corpo opcional `{ "studentId": "...", "name": "..." }`. Sem `studentId`, a cópia é para o mesmo aluno (é assim que se cria a nova versão de uma ficha ativa); com `studentId`, para outro aluno com vínculo ativo com o treinador (senão `404`). Copia a árvore inteira com ids novos, em `DRAFT`, com `clonedFromId` apontando a origem; a origem não muda. Itens cujo exercício não está mais disponível para o dono (arquivado ou de outra biblioteca) ficam de fora e voltam em `removedItems: [{ "sessionName", "exerciseId", "exerciseName" }]`.

**Versões (`GET /mesocycles/{id}/versions`):** a história da ficha para o mesmo aluno, ligada por `clonedFromId`, da primeira à mais nova: `[{ "id", "versionNumber", "name", "status", "clonedFromId", "createdAt", "activatedAt", "archivedAt", "isCurrent" }]`. Clone para outro aluno começa uma história nova. `PUT` numa ficha ativa responde `409 MESOCYCLE_NOT_EDITABLE` com `details[0].newVersion` indicando o clone: a nova versão é o rascunho derivado; ao ativá-la, a anterior é arquivada sem mudar a árvore, e as sessões executadas continuam apontando para as sessões prescritas da época.

**Ativação:** numa transação só, arquiva a ficha ativa anterior do aluno, ativa esta e grava o evento `MesocycleActivated` (outbox; o worker entrega e a notificação "novo treino" é criada para o aluno). Sem `startsOn`, o início é a data de hoje no fuso do aluno. A linha ativa fica travada e o índice parcial `mesocycles_one_active_per_student` garante um ativo por aluno mesmo com duas ativações ao mesmo tempo. Ativar de novo uma ficha já ativa responde `200` sem mudar nada nem gerar outro evento; ficha arquivada não volta (`409 MESOCYCLE_INVALID_TRANSITION`); ficha incompleta é `422`. Arquivar rascunho que nunca ativou também é `409 MESOCYCLE_INVALID_TRANSITION`.

**Rascunho e salvamento automático:** a resposta traz também `version`, `ownerId`, `clonedFromId`, `updatedAt`, `activatedAt`, `archivedAt` e, em cada sessão, `estimatedMinutes`. O `PUT` exige o campo `version` com a versão lida: se outra aba salvou antes, a resposta é `409 VERSION_CONFLICT` e nada muda (o cliente recarrega). Cada `PUT` troca a árvore inteira numa transação e gera ids novos para sessões e itens do rascunho. `PUT` em ficha que não é `DRAFT` responde `409 MESOCYCLE_NOT_EDITABLE`; `DELETE` fora de rascunho, `409 MESOCYCLE_INVALID_TRANSITION`. Cada `exerciseId` precisa ser um exercício não arquivado e visível ao dono da ficha (base ou dele); senão, `422` no item (`sessions[0].items[1].exerciseId`). `GET /mesocycles?studentId=` devolve o resumo (`sessionCount`, `itemCount`) das fichas que o treinador prescreveu para o aluno, mais novas primeiro.

### Templates

| Método | Caminho | Descrição |
| --- | --- | --- |
| GET | `/templates` | Templates do treinador |
| POST | `/templates` | Cria a partir de um mesociclo: `{ "name", "description", "fromMesocycleId" }` |
| GET | `/templates/{id}` | Estrutura do template |
| DELETE | `/templates/{id}` | Exclui |
| POST | `/templates/{id}/instantiate` | Cria um `DRAFT` independente para um aluno: `{ "studentId": "..." }` |

Só treinador (`@Roles('TRAINER')`; aluno recebe `403 FORBIDDEN`); template de outro treinador é `404`. O template guarda só a estrutura (sessões, itens, blocos, objetivo e a duração em semanas da ficha de origem, `weeks`), nunca o aluno nem as datas. `fromMesocycleId` precisa ser uma ficha do treinador com vínculo ativo (senão `404`); `name` até 120 e `description` até 500 caracteres (`422`).

Lista (`GET /templates`): `[{ "id", "name", "description", "focus", "weeks", "sessionCount", "itemCount", "createdAt", "updatedAt" }]`, mais novos primeiro. Detalhe: o mesmo mais `sessions` no formato da ficha (sem os ids prescritos), com o resumo de cada `exercise` e `estimatedMinutes`.

Instanciar aceita também `name` opcional (padrão: o nome do template) e devolve o rascunho no formato do clone, com `removedItems` para exercícios que deixaram de estar disponíveis; `startsOn` e `endsOn` saem `null` (o início é do aluno). A cópia é independente: editar a ficha não muda o template, e excluir o template não muda as fichas criadas com ele (RF-W07).

### Fichas do ponto de vista do aluno

| Método | Caminho | Descrição |
| --- | --- | --- |
| GET | `/me/mesocycle/active` | Ficha ativa completa (usada para baixar para uso offline) |
| GET | `/me/workouts` | Lista "Meus treinos" (RF-M13); filtro `search` |
| GET | `/me/workouts/today` | Tela inicial: o treino do dia e tudo que a tela mostra |
| GET | `/me/workouts/{prescribedSessionId}` | Prévia da sessão (sem iniciar cronômetro) |

`GET /me/workouts` — item:

```json
{
  "prescribedSessionId": "0193e7...",
  "name": "Treino A",
  "subtitle": "Peito e tríceps",
  "order": 1,
  "estimatedMinutes": 50,
  "exerciseCount": 5
}
```

`estimatedMinutes` = soma de (séries × tempo médio de execução) + descansos prescritos; o servidor calcula.

Só aluno (`403 FORBIDDEN` para treinador) e só a ficha `ACTIVE` dele. Sem ficha ativa, `GET /me/mesocycle/active` responde `{ "data": null }` e `GET /me/workouts`, `[]` (o app mostra o estado vazio; não é erro). `search` filtra por nome ou subtítulo da sessão, sem diferenciar acento nem maiúscula. `GET /me/mesocycle/active` devolve o mesmo formato de `GET /mesocycles/{id}`. `GET /me/workouts/{prescribedSessionId}` devolve o item da lista mais `mesocycleId`, `mesocycleName` e `items` no formato dos itens da ficha (com o resumo de `exercise`); sessão que não é da ficha ativa do aluno é `404`. Mídia, instruções e alternativas de cada exercício vêm de `GET /exercises/{id}` e `GET /exercises/{id}/alternatives`, que o aluno lê na biblioteca do treinador.

`GET /me/workouts/today`:

```json
{
  "data": {
    "greetingName": "Carlos",
    "workout": {
      "prescribedSessionId": "0193e7...",
      "name": "Treino A",
      "subtitle": "Peito e tríceps",
      "estimatedMinutes": 50,
      "exerciseCount": 5,
      "items": [
        {
          "prescribedItemId": "0193e8...",
          "order": 1,
          "exercise": { "id": "0193f7...", "name": "Supino reto barra", "thumbnailUrl": "https://cdn.../supino.jpg" },
          "sets": 4, "repsMin": 8, "repsMax": 12, "restSeconds": 90, "cadence": "3010", "note": null,
          "group": null,
          "previousSets": [ { "setNumber": 1, "loadKg": 85, "reps": 10 }, { "setNumber": 2, "loadKg": 85, "reps": 9 } ],
          "canSubstitute": true
        }
      ]
    },
    "weekFrequency": [
      { "localDate": "2026-11-09", "weekday": "MON", "trained": true },
      { "localDate": "2026-11-10", "weekday": "TUE", "trained": true },
      { "localDate": "2026-11-11", "weekday": "WED", "trained": false, "isToday": true }
    ],
    "lastTrainerMessage": { "id": "0193a9...", "text": "Foque na progressão de carga no supino hoje!", "sentAt": "2026-11-11T09:00:00Z" },
    "gamification": { "currentStreak": 12, "trainedDaysThisWeek": 3, "goalDays": 5 },
    "activeSession": null
  }
}
```

`previousSets` é o *ghost data* (RF-M07): carga e repetições da mesma série na última sessão com aquele exercício; vazio quando não há histórico. `weekFrequency` traz os 7 dias da semana corrente (segunda a domingo, `localDate` no fuso do aluno). `activeSession` não é `null` se já existe sessão em andamento (apenas uma por aluno). **A sessão do dia** é a próxima da rotação (A, B, C...) ainda não concluída; sem ficha ativa a resposta traz `"workout": null` e o cliente mostra o estado vazio (vincular treinador ou criar ficha própria, RN04).

Na versão atual, `workout` traz também `mesocycleId` e `order`; `lastTrainerMessage` volta `null` até as mensagens e `gamification` traz `currentStreak`, `trainedDaysThisWeek` (dias válidos na semana atual) e `goalDays` (meta da semana). A rotação considera só as sessões finalizadas (não excluídas) da ficha ativa: a seguinte à última feita, voltando à primeira depois da última; com sessão em andamento, ela é o `workout`. `previousSets` vem da última sessão finalizada com aquele exercício (sem séries extras); `canSubstitute` diz se há alternativa aprovada.

## 6. Execução de treino e sincronização offline

Módulo **Execução**. Requisitos: RF-M05 a RF-M11, RNF02, RF-G10, RN05.

### Princípio: o cliente registra fatos, o servidor decide consequências

O app grava tudo primeiro no SQLite local e envia **mutações** em lote. Cada mutação tem um `clientMutationId` (UUID v7 gerado no aparelho) usado como chave de idempotência: reenviar a mesma mutação não grava duas vezes. Pontos, sequência e badges **nunca** são calculados no app; o app mostra "pendente" até o servidor confirmar.

| Método | Caminho | Descrição |
| --- | --- | --- |
| POST | `/sync/push` | Envia um lote de mutações (até 100 por chamada), em ordem |
| GET | `/sync/pull?cursor=` | Baixa mudanças do servidor desde o cursor (ficha ativa, vínculo, estado de gamificação, mensagens novas) |
| GET | `/me/sessions/active` | Sessão em andamento (ou `null`) |
| GET | `/me/sessions` | Histórico de sessões finalizadas, paginado por cursor (filtros `from`, `to`) |
| GET | `/me/sessions/{sessionId}` | Detalhe série a série de uma sessão |

O mesmo conteúdo pode ser enviado em endpoints REST isolados no futuro, mas **na versão 1 a escrita da execução acontece somente por `/sync/push`**, tanto online quanto offline, para existir um único caminho a testar.

**Decisão (spike FT-5, `docs/spikes/sync.md`):** fila de mutações própria no app, sem PowerSync. Na versão 1, o app só coloca na fila as mutações da execução do treino; `MESSAGE_SEND` e `BODY_MEASUREMENT_ADD` ficam no contrato, mas mensagens e medidas são enviadas pelos endpoints REST com conexão.

### `POST /sync/push`

```json
{
  "deviceId": "0193aa...",
  "mutations": [
    {
      "clientMutationId": "0193b001-...",
      "type": "SESSION_START",
      "occurredAt": "2026-11-12T20:00:03Z",
      "payload": { "sessionId": "0193b000-...", "prescribedSessionId": "0193e7..." }
    },
    {
      "clientMutationId": "0193b002-...",
      "type": "SET_UPSERT",
      "occurredAt": "2026-11-12T20:06:40Z",
      "payload": {
        "sessionId": "0193b000-...",
        "setId": "0193b003-...",
        "prescribedItemId": "0193e8...",
        "exerciseId": "0193f7...",
        "setNumber": 1,
        "loadKg": 87.5,
        "reps": 10,
        "actualRestSeconds": 92,
        "isExtra": false,
        "completedAt": "2026-11-12T20:06:40Z"
      }
    },
    {
      "clientMutationId": "0193b0ff-...",
      "type": "SESSION_FINISH",
      "occurredAt": "2026-11-12T20:58:10Z",
      "payload": { "sessionId": "0193b000-...", "rpe": 8 }
    }
  ]
}
```

**Tipos de mutação (`type`):**

| Tipo | Payload | Efeito |
| --- | --- | --- |
| `SESSION_START` | `sessionId`, `prescribedSessionId` | Cria a sessão executada; recusa se já há uma ativa (`ACTIVE_SESSION_EXISTS`) |
| `SET_UPSERT` | dados da série (acima) | Cria ou atualiza a série; carga 0 a 1000 kg, reps 1 a 100 |
| `SET_DELETE` | `sessionId`, `setId` | Apaga série concluída |
| `EXERCISE_NOTE` | `sessionId`, `prescribedItemId`, `text` | Observação do aluno ao treinador |
| `EXERCISE_SUBSTITUTE` | `sessionId`, `prescribedItemId`, `substituteExerciseId` | Troca valida somente nas alternativas aprovadas; fica na auditoria |
| `EXERCISE_SKIP` | `sessionId`, `prescribedItemId` | Marca como não realizado |
| `SESSION_FINISH` | `sessionId`, `rpe` (1 a 10) | Finaliza e dispara recálculo |
| `SESSION_DELETE` | `sessionId` | Exclui sessão dentro da janela de 24 h |
| `BODY_MEASUREMENT_ADD` | igual à seção 3 | Registra peso/medidas feitos offline |
| `MESSAGE_SEND` | `conversationId`, `messageId`, `text` | Mensagens escritas offline |

As séries extras usam `isExtra: true` e `prescribedItemId` do exercício ao qual se somam. O servidor aceita `SET_UPSERT`, `SET_DELETE` e `SESSION_DELETE` em sessão finalizada só dentro de 24 horas (`sessionEditWindowHours`); depois disso devolve `409 SESSION_EDIT_WINDOW_EXPIRED` para aquela mutação. Uma sessão sem atividade por 4 horas (`sessionAutoCloseInactivityHours`) é encerrada automaticamente pelo servidor com o que foi registrado: o job `session-auto-close` roda a cada 15 minutos, fecha a sessão no instante do último registro, sem `rpe` e com `closedBy: "SYSTEM"`; a janela de edição conta a partir desse fim.

**Resposta `200`** (sempre `200` se o lote foi processado; o resultado de cada mutação está no corpo):

```json
{
  "data": {
    "results": [
      { "clientMutationId": "0193b001-...", "status": "APPLIED" },
      { "clientMutationId": "0193b002-...", "status": "DUPLICATE" },
      {
        "clientMutationId": "0193b0ff-...",
        "status": "APPLIED",
        "sessionSummary": {
          "sessionId": "0193b000-...",
          "durationSeconds": 3367,
          "volumeKg": 5200,
          "completedSets": 18,
          "prescribedSets": 20,
          "personalRecords": [ { "exerciseId": "0193f7...", "type": "LOAD", "valueKg": 90 } ],
          "countedForGamification": true,
          "notCountedReason": null,
          "lateAccepted": null,
          "unlockedBadges": [ { "key": "IRON_ROUTINE", "name": "Fera da Rotina", "icon": "fera-da-rotina", "unlockedAt": "2026-11-12T20:58:11Z" } ],
          "pendingConfirmations": []
        }
      }
    ],
    "nextPullCursor": "eyJ0IjoiMjAy..."
  }
}
```

`status` de cada resultado:

| Valor | Significado | O que o cliente faz |
| --- | --- | --- |
| `APPLIED` | Gravada | Remove da fila |
| `DUPLICATE` | Já havia sido gravada com esta chave | Remove da fila (não é erro) |
| `REJECTED` | Regra violada (ex.: `SESSION_EDIT_WINDOW_EXPIRED`, validação), com `error` no mesmo formato da seção 2 | Remove da fila e mostra o motivo; **não** tenta de novo |
| `DEFERRED` | Depende de uma mutação anterior que ainda não chegou | Mantém na fila e reenvia depois |

**Regras por tipo:** `EXERCISE_SKIP`, `EXERCISE_SUBSTITUTE` e `SESSION_FINISH` exigem a sessão em andamento (`409 SESSION_NOT_IN_PROGRESS`). Trocar de volta para o exercício prescrito desfaz a troca; depois da troca, as séries daquele item precisam vir com o `exerciseId` do substituto (`422`, campo `exerciseId`). `EXERCISE_NOTE` com texto vazio apaga a observação e vale também na janela de edição. `SET_DELETE` de uma série que não existe é aplicado sem efeito. `SESSION_DELETE` repetido não muda nada; mutações para uma sessão excluída são `404`.

**Regras do processamento:** só aluno (`403 FORBIDDEN` para treinador). Lote malformado (sem `deviceId`, vazio, mais de 100, `type` fora da tabela) é `422` inteiro; o `payload` de cada tipo é validado na mutação, e o problema vira `REJECTED` com `details[].field` prefixado por `payload.` (ex.: `payload.sessionId`) ou com o campo da regra (`loadKg`, `reps`, `completedAt`). Cada mutação roda na sua transação, com a chave e o efeito juntos; uma recusa desfaz só o efeito dela e grava a chave como `REJECTED`, então o reenvio responde `DUPLICATE`. A mutação que cita uma sessão que ainda não chegou (`SET_UPSERT` antes do `SESSION_START`) volta `DEFERRED` e não grava a chave. Sessão de outro aluno, sessão excluída ou sessão prescrita que não é de uma ficha já ativada do aluno são `404 NOT_FOUND`; o treino feito offline de uma ficha que foi arquivada depois continua aceito (RN05). Instantes mais de 10 minutos à frente do relógio do servidor são recusados. `BODY_MEASUREMENT_ADD` e `MESSAGE_SEND` não são aceitos pela fila na versão 1 (`422`, campo `type`; decisão do spike FT-5). `countedForGamification` só volta `null` quando a gamificação falhou ao avaliar: a sessão fica gravada e o worker recalcula depois. Recordes pessoais e confirmações de carga ainda voltam como listas vazias.

Falhas de rede ou `5xx` no lote inteiro: o cliente reenvia o mesmo lote com espera crescente; pela idempotência nada duplica. `sessionSummary` vem apenas em `SESSION_FINISH` aplicado; os totais (`durationSeconds` do início ao fim informado, `volumeKg` de todas as séries, `completedSets` sem as extras e `prescribedSets` da sessão prescrita) são calculados e gravados no servidor, e a finalização grava o evento `SessionFinished` na mesma transação. Quando a sessão não conta para a gamificação, `countedForGamification` é `false` e `notCountedReason` é `"LESS_THAN_50_PERCENT_SETS"`, `"SHORTER_THAN_15_MINUTES"`, `"NO_PRESCRIBED_SETS"` (sessão prescrita sem séries) ou `"LATE_SYNC_WINDOW_EXPIRED"`.

**Sincronização tardia:** `sessionSummary.lateAccepted` é `null` quando a finalização chegou ao servidor na mesma semana (segunda a domingo, no fuso da sessão) em que o treino foi feito. Chegou depois da semana: `true` se chegou até `lateSyncWindowDays` (7) dias depois do dia do treino (a semana antiga é reaberta e recalculada, e pode conceder badge), `false` se passou da janela (a sessão fica no histórico, mas não conta para dia, semana, sequência nem badge). Vale o instante em que o servidor recebeu a finalização, não o `occurredAt` informado pelo aparelho.

**Decisão (RNF07):** o recálculo da **semana corrente** do aluno acontece na mesma requisição de `SESSION_FINISH`, dentro de uma transação; assim o sumário já volta com os badges desbloqueados e o limite de 5 segundos é cumprido. O fechamento semanal e o recálculo de semanas antigas (sincronização tardia, até 7 dias) rodam no worker, e o resultado chega ao app pelo `sync/pull` e pelo evento de WebSocket `gamification.updated`.

### `GET /sync/pull`

Primeira chamada sem `cursor` devolve o estado inicial. Chamadas seguintes devolvem somente o que mudou:

```json
{
  "data": {
    "activeMesocycle": { "id": "0193e6...", "version": 3 },
    "mesocycleChanged": true,
    "link": { "status": "ACTIVE", "trainerId": "0192f0..." },
    "gamification": { "currentStreak": 13, "bestStreak": 13, "completedWeeks": 19 },
    "newMessages": 2,
    "nextPullCursor": "eyJ0IjoiMjAy..."
  }
}
```

Se `mesocycleChanged` for `true`, o app baixa `GET /me/mesocycle/active` para atualizar o treino offline. Para o aluno autônomo, a ficha só muda quando ele mesmo a altera, então o `mesocycleChanged` dele vem `false`.

**Versão atual:** só aluno (`403` para treinador). O cursor é opaco e guarda o estado que o app já tem: a ficha ativa e a versão dela, a última mudança dos exercícios da ficha e a posição na lista de mudanças de sessão. `mesocycleChanged` é `true` quando a ficha ativa, a versão ou algum exercício dela mudou (inclusive quando a ficha deixa de existir: `activeMesocycle: null`). A resposta traz também `unreadNotifications` e `sessionChanges`: sessões do aluno que mudaram no servidor desde o cursor (`sessionId`, `status`, `closedBy`, `finishedAt`, `deleted` e `updatedAt`), em ordem de `updatedAt` e `id`, até 100 por chamada; com `hasMore: true`, o app chama de novo na hora com o `nextPullCursor`. Exclusões chegam como marcação (`deleted: true`), e uma sessão fechada por inatividade chega com `closedBy: "SYSTEM"`. Só entra o que mudou até 5 segundos antes da chamada, para uma transação ainda aberta não ficar para trás do cursor; o mesmo cursor nunca repete nem pula mudança. Na primeira chamada (sem cursor), `sessionChanges` vem vazio e a posição começa na mudança mais recente. `gamification` traz `currentStreak`, `bestStreak` e `completedWeeks` (o mesmo estado de `GET /me/gamification`); `newMessages` vem `null` até as mensagens. Cursor inválido é `422`.

### `GET /me/sessions/{sessionId}`

```json
{
  "data": {
    "id": "0193b000-...",
    "prescribedSessionId": "0193e7...",
    "workoutName": "Treino A",
    "startedAt": "2026-11-12T20:00:03Z",
    "finishedAt": "2026-11-12T20:58:10Z",
    "localDate": "2026-11-12",
    "durationSeconds": 3367,
    "rpe": 8,
    "volumeKg": 5200,
    "countedForGamification": true,
    "editableUntil": "2026-11-13T20:58:10Z",
    "exercises": [
      {
        "prescribedItemId": "0193e8...",
        "exercise": { "id": "0193f7...", "name": "Supino reto barra" },
        "status": "DONE",
        "substitutedFrom": null,
        "note": "Dor leve no ombro.",
        "sets": [
          { "setId": "0193b003-...", "setNumber": 1, "loadKg": 87.5, "reps": 10, "actualRestSeconds": 92, "isExtra": false }
        ]
      }
    ]
  }
}
```

`status` do exercício: `DONE`, `PARTIAL`, `SKIPPED`, `SUBSTITUTED` ou `PENDING` (nenhuma série ainda). A resposta traz também `status` e `closedBy` da sessão (`SYSTEM` quando o servidor fechou por inatividade), `completedSets` e `prescribedSets`; `countedForGamification` fica `null` até a Sprint 7. `GET /me/sessions/active` devolve o mesmo formato (ou `null`), e `GET /me/sessions` devolve o resumo sem `exercises` e sem `editableUntil`, paginado por cursor (20 por padrão, até 100), com `from` e `to` no dia local do aluno. `localDate` é o dia no fuso do aluno em que a sessão começou (uma sessão que cruza a meia-noite conta no dia em que foi iniciada, ERS 5.5).

## 7. Evolução, histórico, timeline e dashboard

Módulo **Evolução**. Requisitos: RF-M12, RF-W10, RF-W11, RF-W12, RF-W14, RN03, RNF04. Todos os cálculos são feitos no servidor (volume, 1RM, variação); o cliente apenas desenha.

| Método | Caminho | Quem | Descrição |
| --- | --- | --- | --- |
| GET | `/me/progress` | Aluno | Gráfico e cartões da aba Evolução |
| GET | `/students/{studentId}/progress` | Treinador | Mesmo contrato, para o aluno escolhido |
| GET | `/students/{studentId}/load-progression` | Treinador | Progressão de cargas por exercício **Fora da 1.0.** |
| GET | `/sessions/timeline` | Treinador | Feed de sessões concluídas da carteira |
| GET | `/sessions/{sessionId}/audit` | Treinador | Prescrito x executado de uma sessão **Fora da 1.0.** |
| GET | `/dashboard` | Treinador | Cartões, alertas, agenda e atividades recentes |

### `GET /me/progress` e `GET /students/{id}/progress`

Parâmetros: `metric` (`VOLUME`, `LOAD`, `ONE_RM`), `period` (`4W`, `3M`, `6M`, `ALL`), `exerciseId` (obrigatório para `LOAD` e `ONE_RM`), `muscleGroup` (opcional, para `VOLUME`).

```json
{
  "data": {
    "metric": "VOLUME",
    "unit": "KG",
    "period": "4W",
    "points": [
      { "weekStart": "2026-10-12", "label": "Sem 1", "value": 3800 },
      { "weekStart": "2026-10-19", "label": "Sem 2", "value": 4200 },
      { "weekStart": "2026-10-26", "label": "Sem 3", "value": 4500 },
      { "weekStart": "2026-11-02", "label": "Sem 4", "value": 4800 },
      { "weekStart": "2026-11-09", "label": "Sem 5", "value": 5200 }
    ],
    "variationPercent": 12.5,
    "variationComparedTo": "PREVIOUS_PERIOD",
    "cards": {
      "oneRm": [
        { "exerciseId": "0193f7...", "exerciseName": "Agachamento livre", "valueKg": 125, "reason": null }
      ],
      "completedSessionsThisMonth": 18
    }
  }
}
```

O 1RM usa a fórmula de Epley sobre a melhor série de até 10 repetições, e só é exibido com no mínimo 3 execuções válidas nas últimas 4 semanas (RN03); senão, `valueKg: null` e `reason: "INSUFFICIENT_DATA"`. Para `LOAD` e `ONE_RM`, cada ponto traz a melhor carga ou o 1RM da semana. `variationPercent` é `null` quando não há período anterior para comparar. **Versão atual (Sprint 6):** `metric` aceita `VOLUME` (padrão), `LOAD` e `ONE_RM` (os dois últimos exigem `exerciseId`). `period` padrão `4W`. As semanas vão de segunda a domingo no fuso do aluno, terminando na semana de hoje: `4W` = 4 pontos, `3M` = 13, `6M` = 26, `ALL` = da semana da primeira série até a atual, até 104. Volume soma carga × repetições das séries válidas (carga ≥ 0 e ao menos 1 repetição, extras inclusive) e semana sem treino vale `0`; carga é a maior da semana no exercício e semana sem treino vale `null`. `variationPercent` compara com o mesmo número de semanas imediatamente antes (soma para volume, máximo para carga). `LOAD` sem `exerciseId` é `422`. A resposta traz também `availableExercises` (os exercícios que o aluno já fez, mais recentes primeiro, até 50), para escolher o gráfico de carga. `completedSessionsThisMonth` conta as sessões finalizadas do mês local até hoje. **1RM (RN03):** com `exerciseId`, a resposta traz `estimatedOneRepMax`: `valueKg` (Epley, carga × (1 + repetições / 30); com 1 repetição, a própria carga), a data-base `basedOn` (`localDate`, `loadKg`, `reps` da série que deu o valor), `validExecutions`, `requiredExecutions` e `missingExecutions` (quantos treinos com o exercício faltam). Conta como execução válida a sessão finalizada com ao menos uma série de carga > 0 e até `oneRmMaxReps` (10) repetições nos últimos `oneRmWindowDays` (28) dias até hoje; com menos de `oneRmMinExecutions` (3), `valueKg` e `basedOn` são `null` e `reason` é `"INSUFFICIENT_DATA"`; o valor é sempre uma estimativa e nunca é inventado. Os três parâmetros ficam em `system_settings`. Com `metric=ONE_RM`, cada ponto é o maior 1RM estimado da semana (ou `null`). `cards.oneRm` traz o mesmo cálculo para os 3 exercícios feitos mais recentemente (`exerciseId`, `exerciseName`, `valueKg`, `reason`, `missingExecutions`). Treinador: aluno sem vínculo ativo com ele é `404`.

### `GET /students/{id}/load-progression`

```json
{
  "data": [
    {
      "exerciseId": "0193f7...",
      "exerciseName": "Supino reto barra",
      "initialLoadKg": 70,
      "currentLoadKg": 90,
      "gainKg": 20,
      "trend": [70, 75, 80, 85, 90]
    }
  ]
}
```

Filtro opcional `exerciseId`. `trend` é a melhor carga por semana, para a miniatura.

### `GET /sessions/timeline`

Filtros: `studentId` (opcional), `cursor`. Paginação de 20 itens, mais recentes primeiro, com índice por aluno e data para ficar abaixo de 1000 ms (RNF04).

```json
{
  "data": [
    {
      "sessionId": "0193b000-...",
      "student": { "id": "0193c4...", "name": "Carlos Eduardo" },
      "workoutName": "Treino A",
      "finishedAt": "2026-11-12T20:58:10Z",
      "durationSeconds": 3367,
      "volumeKg": 5200,
      "rpe": 8,
      "highRpe": false,
      "hasSubstitutions": true,
      "hasNotes": true
    }
  ],
  "page": { "limit": 20, "nextCursor": "eyJ0Ijoi...", "hasMore": true }
}
```

`highRpe` é `true` para RPE 9 ou 10 (destaque de atenção). Só treinador (`403` para aluno); `studentId` de aluno sem vínculo ativo com ele é `404`, e sem `studentId` o feed junta só os alunos com vínculo ativo. Cada item traz também `localDate`, o dia local do aluno em que a sessão começou. `limit` vai de 1 a 100 (padrão 20). O aluno vê o próprio histórico em `GET /me/sessions` (seção 6). Nesta versão a timeline só tem sessões finalizadas; medidas, mudanças de ficha e marcos ficam para quando houver tela que os use.

### `GET /sessions/{sessionId}/audit`

A comparação usa a chave estrangeira da sessão executada para a prescrita (RN05):

```json
{
  "data": {
    "sessionId": "0193b000-...",
    "student": { "id": "0193c4...", "name": "Carlos Eduardo" },
    "workoutName": "Treino A",
    "finishedAt": "2026-11-12T20:58:10Z",
    "rpe": 8,
    "exercises": [
      {
        "exercise": { "id": "0193f7...", "name": "Supino reto barra" },
        "prescribed": { "sets": 4, "repsMin": 8, "repsMax": 12, "restSeconds": 90 },
        "executed": {
          "sets": [
            { "setNumber": 1, "loadKg": 87.5, "reps": 10, "actualRestSeconds": 92, "isExtra": false },
            { "setNumber": 2, "loadKg": 87.5, "reps": 7, "actualRestSeconds": 120, "isExtra": false }
          ]
        },
        "differences": [ { "setNumber": 2, "type": "REPS_BELOW_RANGE" } ],
        "substitutedFrom": null,
        "studentNote": "Dor leve no ombro."
      }
    ]
  }
}
```

Tipos de `differences`: `REPS_BELOW_RANGE`, `REPS_ABOVE_RANGE`, `REST_LONGER`, `REST_SHORTER`, `EXTRA_SET`, `SET_MISSING`, `SKIPPED`.

### `GET /dashboard`

```json
{
  "data": {
    "cards": {
      "activeStudents": { "value": 24, "variationThisMonth": 3 },
      "workoutsToday": { "completed": 6, "expected": 14 },
      "expiringMesocycles": { "count": 4, "withinDays": 7 },
      "averageWeeklyFrequency": { "value": 3.8, "unit": "DAYS" }
    },
    "alerts": [
      { "type": "HIGH_RPE", "student": { "id": "0193c4...", "name": "Carlos" }, "sessionId": "0193b000-...", "occurredAt": "2026-11-12T20:58:10Z" },
      { "type": "INACTIVE_4_DAYS", "student": { "id": "0193c5...", "name": "Marina" }, "daysSinceLastWorkout": 5 },
      { "type": "STREAK_BROKEN", "student": { "id": "0193c6...", "name": "Paulo" }, "previousStreak": 6 },
      { "type": "NO_MESOCYCLE_NEXT_WEEK", "student": { "id": "0193c7...", "name": "Ana" } }
    ],
    "agenda": [
      { "type": "MESOCYCLE_EXPIRING", "date": "2026-11-16", "student": { "id": "0193c4...", "name": "Carlos" }, "mesocycleId": "0193e6..." }
    ],
    "recentActivities": [
      { "sessionId": "0193b000-...", "student": { "id": "0193c4...", "name": "Carlos" }, "workoutName": "Treino A", "finishedAt": "2026-11-12T20:58:10Z" }
    ]
  }
}
```

**Versão atual (Sprint 6):** só treinador e só os alunos com vínculo ativo. Cartões: `activeStudents.value` é o número de alunos vinculados e `variationThisMonth` quantos se vincularam no mês (fuso do treinador); `workoutsToday.completed` conta as sessões finalizadas hoje, no dia local de cada aluno, e `expected` os alunos com ficha ativa; `expiringMesocycles` conta as fichas ativas que terminam nos próximos 7 dias; `averageWeeklyFrequency` é a média de dias treinados na semana corrente (segunda até hoje, no fuso de cada aluno); `unreadMessages` vem `null` até o chat. Alertas, nesta ordem de prioridade: `HIGH_RPE` (RPE 9 ou 10 nos últimos 7 dias, com `sessionId`, `occurredAt` e `rpe`), `INACTIVE_4_DAYS` (4 dias ou mais sem treinar, contando do vínculo para quem nunca treinou; mais dias primeiro) e `NO_MESOCYCLE_NEXT_WEEK` (sem ficha ativa ou com ficha que termina antes do fim da semana que vem). `STREAK_BROKEN` entra com a gamificação (Sprint 7). A agenda traz os vencimentos de ficha dos próximos 14 dias, em ordem de data (com `mesocycleName`), e `recentActivities` as 5 sessões mais recentes da carteira. Cada parte vem de uma consulta agregada para a carteira inteira.

O alerta `STREAK_BROKEN` só aparece para sequências anteriores de 4 semanas ou mais (RF-G11). **Ponto em aberto:** a ERS cita "avaliações físicas" na agenda, mas não há entidade para elas no modelo de 17 entidades. Nesta versão a agenda só tem vencimentos de ficha (`MESOCYCLE_EXPIRING`); para agendar avaliações, seria preciso criar a entidade e os endpoints.

## 8. Gamificação

Módulo **Gamificação**. Requisitos: RF-G01 a RF-G12, RN06 a RN12, RNF06, RNF07. **Somente leitura para clientes**: não existe endpoint para conceder, remover ou editar badge, sequência ou dia de treino (RN12). A única escrita é a confirmação de carga suspeita feita pelo próprio aluno.

| Método | Caminho | Quem | Descrição |
| --- | --- | --- | --- |
| GET | `/me/gamification` | Aluno | Tela de gamificação: resumo, meta e trilha |
| GET | `/me/gamification/weeks` | Aluno | Trilha de semanas, paginada |
| GET | `/me/gamification/weeks/{weekStart}` | Aluno | Dias treinados de uma semana |
| GET | `/me/badges` | Aluno | Catálogo com estado e progresso. Filtros `category`, `state` |
| GET | `/me/badges/{badgeKey}` | Aluno | Detalhe de um badge |
| GET | `/me/gamification/confirmations` | Aluno | Cargas aguardando confirmação **Fora da 1.0.** |
| POST | `/me/gamification/confirmations/{id}` | Aluno | Confirma ou rejeita o valor (`{ "confirmed": true }`) **Fora da 1.0.** |
| GET | `/students/{studentId}/gamification` | Treinador | Cartão do perfil do aluno |
| GET | `/students/{studentId}/badges` | Treinador | Badges do aluno vinculado, como o aluno vê (filtros `category`, `state`) |
| GET | `/students/{studentId}/gamification/weeks` | Treinador | Semanas do aluno vinculado, paginadas |
| GET | `/gamification/portfolio` | Treinador | Carteira: sequência e último badge por aluno |

### `GET /me/gamification`

```json
{
  "data": {
    "weeklyGoalDays": 5,
    "currentStreak": 12,
    "bestStreak": 12,
    "completedWeeks": 18,
    "currentWeek": {
      "weekStart": "2026-11-09",
      "weekEnd": "2026-11-15",
      "trainedDays": 3,
      "remainingDays": 2,
      "completed": false,
      "trainedLocalDates": ["2026-11-09", "2026-11-10", "2026-11-12"]
    },
    "nextGoal": { "badgeKey": "IRON_MEDAL", "name": "Medalha de Ferro", "targetWeeks": 16, "progressPercent": 75 },
    "track": [
      { "weekNumber": 11, "weekStart": "2026-08-31", "state": "COMPLETED" },
      { "weekNumber": 12, "weekStart": "2026-09-07", "state": "COMPLETED" },
      { "weekNumber": 13, "weekStart": "2026-11-09", "state": "CURRENT" },
      { "weekNumber": 14, "weekStart": "2026-11-16", "state": "FUTURE" }
    ],
    "recentBadges": [
      { "key": "IRON_ROUTINE", "name": "Fera da Rotina", "unlockedAt": "2026-11-02T22:10:00Z" }
    ],
    "streakAtRisk": false
  }
}
```

`state` na trilha: `COMPLETED`, `CURRENT` ou `FUTURE`. A semana só vira `COMPLETED` na hora em que o aluno atinge o quinto dia, antes do domingo (ERS 5.2). `streakAtRisk` é `true` quando os dias restantes na semana (contando hoje) igualam os treinos que faltam. `progressPercent` = sequência atual dividida pela próxima meta, nunca acima de 100. O servidor devolve a trilha desde as semanas concluídas até a próxima meta; para histórico mais antigo, use `/me/gamification/weeks?cursor=`.

### `GET /me/badges`

```json
{
  "data": [
    {
      "key": "LEGEND_OF_STRENGTH",
      "name": "Lenda da Força",
      "description": "Série de levantamento terra com 200 kg ou mais.",
      "category": "STRENGTH",
      "icon": "lenda-da-forca",
      "state": "IN_PROGRESS",
      "progress": { "current": 180, "target": 200, "unit": "KG", "percent": 90 },
      "unlockedAt": null,
      "origin": null
    },
    {
      "key": "IRON_ROUTINE",
      "name": "Fera da Rotina",
      "description": "12 semanas concluídas consecutivas.",
      "category": "CONSISTENCY",
      "icon": "fera-da-rotina",
      "state": "UNLOCKED",
      "progress": { "current": 12, "target": 12, "unit": "WEEKS", "percent": 100 },
      "unlockedAt": "2026-11-02T22:10:00Z",
      "origin": { "type": "WEEK", "weekStart": "2026-10-26" }
    }
  ]
}
```

`category`: `CONSISTENCY`, `VOLUME`, `STRENGTH`. `state`: `LOCKED`, `IN_PROGRESS`, `UNLOCKED`. `origin.type`: `SESSION` (com `sessionId`) ou `WEEK` (com `weekStart`). Badge desbloqueado nunca volta a bloqueado (RN09). `progress.current` nunca passa de `target`.

### Confirmação de carga suspeita

Para badges de força, uma carga mais de 50% acima do melhor registro anterior fica pendente (ERS 5.4):

```json
{
  "data": [
    {
      "id": "0193f0...",
      "exerciseName": "Levantamento terra",
      "loadKg": 210,
      "previousBestKg": 130,
      "sessionId": "0193b000-...",
      "createdAt": "2026-11-12T20:58:11Z"
    }
  ]
}
```

`POST .../confirmations/{id}` com `{ "confirmed": true }` conta a carga para o badge; com `false` ela é descartada para a gamificação (a série permanece no histórico).

### Versão atual (Sprint 7)

- Todas as rotas da tabela estão publicadas, menos as de confirmação de carga suspeita (`/me/gamification/confirmations`), que ficam para depois: `pendingConfirmations` volta vazio.
- `GET /me/gamification`: `currentWeek.remainingDays` é quantos treinos faltam para a meta (meta − dias válidos, nunca negativo). `nextGoal` é o menor marco de sequência (critério `CONSECUTIVE_WEEKS`) ainda não conquistado, ou `null`. A trilha traz as semanas da sequência atual, a semana corrente (`CURRENT`, ou `COMPLETED` se a meta já foi batida) e até 12 semanas futuras, até a próxima meta.
- `GET /me/gamification/weeks` (`cursor`, `limit`): semanas gravadas até a atual, da mais recente para a mais antiga, com `{ weekStart, weekEnd, trainedDays, goalDays, completed, completedAt, closed }`. `goalDays` é a meta vigente quando a semana começou; `closed` indica que o worker já fechou a semana.
- `GET /me/gamification/weeks/{weekStart}`: a mesma semana com `days: [{ localDate, valid, reason }]` (os dias com sessão finalizada; `reason` é o `notCountedReason` do dia que não valeu). `weekStart` precisa ser uma segunda-feira (`422`, campo `weekStart`); semana sem dados volta zerada.
- `GET /me/badges`: `progress.unit` é `SESSIONS`, `WEEKS` ou `KG`, e `progress.percent` vai de 0 a 100. Os badges de força usam a carga da série em exercício base com `badgeKey` (RN10), só em sessões que contam para a gamificação. `origin` aponta o primeiro fato que atingiu o critério na linha do tempo, então não depende da ordem em que as sessões chegaram.
- `GET /gamification/portfolio`: só os alunos com vínculo ativo; `atRisk` aceita `true` ou `false`; empate na ordenação vai pelo nome. `latestBadgeAt` ordena pelo badge mais recente (aluno sem badge por último).

### Visão do treinador

`GET /students/{id}/gamification`:

```json
{
  "data": {
    "currentStreak": 12,
    "bestStreak": 12,
    "completedWeeks": 18,
    "trainedDaysThisWeek": 3,
    "goalDays": 5,
    "latestBadges": [ { "key": "IRON_ROUTINE", "name": "Fera da Rotina", "unlockedAt": "2026-11-02T22:10:00Z" } ]
  }
}
```

`GET /gamification/portfolio` (filtros `atRisk=true`, `sort=currentStreak|bestStreak|latestBadgeAt`, `cursor`):

```json
{
  "data": [
    {
      "student": { "id": "0193c4...", "name": "Carlos Eduardo" },
      "currentStreak": 12,
      "bestStreak": 12,
      "latestBadge": { "key": "IRON_ROUTINE", "name": "Fera da Rotina", "unlockedAt": "2026-11-02T22:10:00Z" },
      "streakAtRisk": false
    }
  ],
  "page": { "limit": 20, "nextCursor": null, "hasMore": false }
}
```

Não há ranking entre alunos e nenhum endpoint expõe dados de um aluno a outro. A carga inicial do histórico (RF-G12) é um job interno executado uma vez no lançamento do módulo, sem endpoint público e sem notificações.

### Eventos em tempo real

Quando o worker fecha uma semana ou recalcula uma semana antiga, o servidor emite no WebSocket do aluno o evento `gamification.updated` com o mesmo corpo de `GET /me/gamification`. Se o app estiver fechado, a push de gamificação (máximo uma por dia) leva o usuário de volta.

## Feedback do beta

`POST /feedback` (qualquer usuário logado) com `{ "category": "BUG", "message": "O cronômetro parou no descanso.", "screen": "/sessao" }` responde `201` com `{ id, createdAt }`. `category` é `BUG`, `SUGGESTION`, `QUESTION` ou `OTHER`; `message` de 5 a 2000 caracteres; `screen` (opcional, até 120) é a rota em que a pessoa estava. A origem sai dos cabeçalhos: `X-Client: mobile` com `X-App-Version` marca o app e a versão; sem eles, o painel web. O feedback fica no banco (tabela `feedback`, a fila de triagem) e, com `SUPPORT_EMAIL` configurado, vai por e-mail para o suporte com o nome e o papel de quem enviou. Limite de 20 por hora por IP. Entra na exportação de dados e sai na exclusão da conta.

## 9. Chat, notificações e arquivos

Módulo **Comunicação**. Requisitos: RF-M14, RF-M15, RF-W15, RF-G09, RF-W09.

### Chat

Uma conversa por vínculo (treinador e aluno). Mensagens de texto de até 2.000 caracteres, com status `SENT` e `READ`.

| Método | Caminho | Quem | Descrição |
| --- | --- | --- | --- |
| GET | `/conversations` | Logado | Conversas do usuário com última mensagem e não lidas (treinador: uma por aluno; aluno: no máximo uma) |
| GET | `/conversations/{conversationId}/messages` | Participante | Histórico paginado por cursor (mais recentes primeiro) |
| POST | `/conversations/{conversationId}/messages` | Participante | Envia mensagem |
| POST | `/conversations/{conversationId}/read` | Participante | Marca como lidas até uma mensagem |

Envio: `{ "messageId": "0193aa10-...", "text": "Muito bom! Consegui aumentar a carga." }`. O `messageId` é um UUID v7 gerado no cliente e funciona como chave de idempotência; mensagens escritas offline vão pela mutação `MESSAGE_SEND` do `/sync/push` (seção 6) e o mesmo `messageId` evita duplicata. Resposta `201`:

```json
{
  "data": {
    "id": "0193aa10-...",
    "conversationId": "0193a900-...",
    "sender": { "id": "0193a1...", "name": "Carlos Eduardo", "role": "STUDENT" },
    "text": "Muito bom! Consegui aumentar a carga.",
    "sentAt": "2026-11-12T21:10:00Z",
    "readAt": null,
    "status": "SENT"
  }
}
```

`GET /conversations` — item:

```json
{
  "id": "0193a900-...",
  "participant": { "id": "0192f0...", "name": "João Silva", "role": "TRAINER" },
  "lastMessage": { "text": "Foque na progressão de carga no supino hoje!", "sentAt": "2026-11-11T09:00:00Z", "fromMe": false },
  "unreadCount": 1
}
```

Texto com mais de 2.000 caracteres devolve `422 VALIDATION_ERROR`. Mensagens de um vínculo encerrado ficam somente leitura (`409 LINK_NOT_ACTIVE` ao enviar).

**Versão atual (Sprint 8):** a conversa de cada vínculo é criada na primeira vez que um dos dois lista as conversas (vínculo novo, inclusive depois de um encerrado, tem conversa nova); o item traz também `readOnly` (`true` quando o vínculo foi encerrado). Quem não participa da conversa recebe `404`. Reenviar o mesmo `messageId` com o mesmo texto devolve a mensagem já gravada (`201`, sem duplicar nem avisar de novo); com texto diferente, ou em outra conversa, é `409 IDEMPOTENCY_CONFLICT`. O horário `sentAt` é o do servidor. `POST .../read` recebe `{ "upToMessageId": "..." }`, marca como lidas as mensagens do outro lado até ela (inclusive) e responde `{ conversationId, upToMessageId, readAt, marked }`; mensagem de outra conversa é `404`. Cada mensagem nova vira notificação para o destinatário (`TRAINER_MESSAGE` ou `STUDENT_MESSAGE`, título `Nova mensagem de <nome>`, até 140 caracteres do texto, `target: { screen: "CONVERSATION", params: { conversationId } }`); a push só sai se o destinatário não estava conectado ao WebSocket naquele momento. A mensagem com anexo entra na FT-53. `MESSAGE_SEND` continua fora do `/sync/push` (decisão do spike FT-5): o app reenvia pelo REST com o mesmo `messageId`.

### Notificações

| Método | Caminho | Descrição |
| --- | --- | --- |
| GET | `/notifications` | Lista do sino; filtro `unread=true`; paginada |
| GET | `/notifications/unread-count` | Contador do indicador do sino |
| POST | `/notifications/read` | Marca como lidas: `{ "ids": [...] }` ou `{ "all": true }` |

```json
{
  "id": "0193c001-...",
  "type": "BADGE_UNLOCKED",
  "title": "Nova conquista: Fera da Rotina",
  "body": null,
  "createdAt": "2026-11-12T20:58:11Z",
  "readAt": null,
  "target": { "screen": "GAMIFICATION_BADGE", "params": { "badgeKey": "IRON_ROUTINE" } }
}
```

`GET /notifications/unread-count` responde `{ "data": { "unread": 3 } }`; `POST /notifications/read` responde quantas marcou agora (`{ "marked": 2 }`) e só alcança as do próprio usuário. Notificações geradas por eventos de domínio guardam o id do evento: o worker entrega cada evento pelo menos uma vez (job `outbox-dispatch`, a cada minuto), e a segunda entrega não cria outra notificação. A primeira é `NEW_MESOCYCLE` ("Novo treino disponível"), criada quando uma ficha é ativada, com `target: { "screen": "WORKOUTS", "params": { "mesocycleId": "..." } }`. Toda notificação criada vira também uma push para os aparelhos registrados (`/me/devices`), se a categoria estiver ligada e fora do horário silencioso do usuário (`/me/preferences`); a notificação dentro do app é criada de qualquer jeito. A push leva só o título, o texto (sem o texto da mensagem quando `messagePreview` é `false`) e `data: { notificationId, screen, ...params }` para o app abrir a tela; nunca leva dado de saúde. O envio é pelo serviço de push do Expo, depois do commit (evento `NotificationCreated` no outbox); reentrega do evento não repete a push, e token recusado como `DeviceNotRegistered` é apagado.

`type` aceitos: `NEW_MESOCYCLE`, `TRAINER_MESSAGE`, `WORKOUT_REMINDER`, `REST_FINISHED` (local, gerada no aparelho e não pela API), `WEEK_COMPLETED`, `STREAK_AT_RISK`, `BADGE_UNLOCKED`, `STREAK_BROKEN`, `VIDEO_REVIEWED`, e para o treinador `STUDENT_MESSAGE`, `STUDENT_HIGH_RPE`, `STUDENT_PAIN_REPORTED`, `VIDEO_SUBMITTED`. O campo `target` diz ao app para qual tela navegar ao tocar. As preferências de cada tipo ficam em `/me/preferences` (seção 3). No máximo uma push de gamificação por dia; o lembrete de treino usa o horário configurado pelo aluno.

### Arquivos e mídia

Envio em duas etapas, direto ao armazenamento, para a API não carregar os bytes:

1. `POST /files/uploads` com `{ "purpose": "EXERCISE_MEDIA", "fileName": "supino.mp4", "contentType": "video/mp4", "sizeBytes": 4200000 }` devolve `{ "data": { "fileId": "...", "uploadUrl": "https://...", "headers": { "Content-Type": "video/mp4" }, "expiresAt": "..." } }`.
2. O cliente envia o arquivo com `PUT` para `uploadUrl`.
3. `POST /files/{fileId}/complete` confirma; a API verifica tipo e tamanho reais e responde `200`, ou `413 FILE_TOO_LARGE` / `415 UNSUPPORTED_MEDIA_TYPE`.

`purpose`: `EXERCISE_MEDIA` (JPG, PNG, MP4, até 10 MB), `STUDENT_DOCUMENT` (PDF, até 10 MB, só treinador), `CHAT_ATTACHMENT` (JPG, PNG ou PDF, até 10 MB, anexo de mensagem) e `STUDENT_UPLOAD` (JPG, PNG ou PDF, até 10 MB, só aluno: exames e fotos).

| Método | Caminho | Quem | Descrição |
| --- | --- | --- | --- |
| POST | `/students/{studentId}/files` | Treinador | Anexa o arquivo enviado ao aluno: `{ "fileId": "...", "title": "Avaliação física · outubro", "shared": true }` **Fora da 1.0.** |
| GET | `/students/{studentId}/files` | Treinador | Todos os arquivos do aluno **Fora da 1.0.** |
| PATCH | `/files/{fileId}` | Treinador | Altera `title` ou `shared` **Fora da 1.0.** |
| DELETE | `/files/{fileId}` | Treinador | Remove **Fora da 1.0.** |
| GET | `/me/shared-files` | Aluno | Arquivos que o treinador marcou como compartilhados **Fora da 1.0.** |
| GET | `/files/{fileId}/download-url` | Participante | URL assinada de download (expira em poucos minutos) |

O aluno só baixa arquivos com `shared: true` do seu próprio treinador; qualquer outro devolve `404`.

**Arquivos enviados pelo aluno (Sprint 8):**

| Método | Caminho | Quem | Descrição |
| --- | --- | --- | --- |
| POST | `/me/attachments` | Aluno | Anexa um arquivo `STUDENT_UPLOAD` já confirmado: `{ "fileId": "...", "title": "Exame de sangue" }` (`201`) |
| GET | `/me/attachments` | Aluno | Os arquivos dele, mais recentes primeiro |
| DELETE | `/me/attachments/{attachmentId}` | Aluno | Remove (`204`) |
| GET | `/me/attachments/{attachmentId}/download-url` | Aluno | URL assinada do próprio arquivo |
| GET | `/students/{studentId}/attachments` | Treinador | Arquivos do aluno vinculado |
| GET | `/students/{studentId}/attachments/{attachmentId}/download-url` | Treinador | URL assinada |

Item: `{ id, title, fileName, contentType, sizeBytes, uploadedAt }`. Arquivo que não está pronto, não é do aluno ou não foi enviado como `STUDENT_UPLOAD` é `422` no campo `fileId`. São dados de saúde: cada leitura do treinador (lista e download) entra no registro de acessos do aluno (`GET /me/privacy/access-log`, `resource: "STUDENT_ATTACHMENT"`). Treinador sem vínculo ativo recebe `404`.

**Anexo no chat:** a mensagem aceita `attachmentFileId` (arquivo `CHAT_ATTACHMENT` confirmado e do próprio remetente; senão `422` no campo) e o texto fica opcional quando há anexo. A mensagem volta com `attachment: { fileId, fileName, contentType, sizeBytes }` (ou `null`), e o item de `GET /conversations` traz `lastMessage.hasAttachment`. O download é `GET /conversations/{conversationId}/messages/{messageId}/attachment-url`, só para os participantes da conversa (`404` para os demais), inclusive depois de o vínculo acabar. Item da lista:

```json
{ "id": "0193d900-...", "title": "Avaliação física · outubro", "fileName": "avaliacao-outubro.pdf", "sizeBytes": 812345, "uploadedAt": "2026-10-31T12:00:00Z", "shared": true }
```

### Vídeos de técnica

O aluno grava (ou escolhe) um vídeo curto de um exercício e envia ao treinador do vínculo ativo; o treinador assiste, marca como revisado e deixa um comentário. Os bytes vão direto ao armazenamento em partes (multipart), sem passar pela API, e o envio pode ser retomado se a conexão cair.

**Limites** (`system_settings`): até `videoMaxDurationSeconds` (60) segundos, `videoMaxBytes` (100 MB) e `videoDailyLimit` (20) envios por aluno em 24 horas. Formatos: MP4 (`video/mp4`) e MOV (`video/quicktime`), conferidos pelo conteúdo. A duração é informada pelo app, que grava com esse limite; a API não reprocessa o vídeo.

**Ciclo de vida:** `UPLOADING` (partes sendo enviadas) → `PENDING_REVIEW` (enviado, aguardando o treinador) → `REVIEWED`. Envio parado em `UPLOADING` por mais de `videoUploadExpiresHours` (24) horas é descartado pelo job `videos-upload-cleanup`.

| Método | Caminho | Quem | Descrição |
| --- | --- | --- | --- |
| POST | `/me/videos` | Aluno | Inicia o envio (`201`): vídeo `UPLOADING` e as URLs das partes |
| GET | `/me/videos/{videoId}/upload` | Aluno | URLs novas e partes já recebidas, para retomar |
| POST | `/me/videos/{videoId}/complete` | Aluno | Fecha o envio; a API confere tamanho e formato e avisa o treinador |
| DELETE | `/me/videos/{videoId}` | Aluno | Cancela o envio ou apaga o vídeo (`204`) |
| GET | `/me/videos` | Aluno | Histórico do aluno, mais recentes primeiro; filtros `status`, `exerciseId`, `month` (`AAAA-MM`); por cursor |
| GET | `/me/videos/{videoId}` | Aluno | Detalhe com `playbackUrl` e o comentário do treinador |
| GET | `/videos` | Treinador | Vídeos recebidos dos alunos vinculados; filtros `studentId`, `exerciseId`, `status`, `month`; por cursor |
| GET | `/videos/pending-count` | Treinador | `{ "pending": 4 }`, para o indicador da aba |
| GET | `/videos/{videoId}` | Treinador | Detalhe com `playbackUrl` |
| POST | `/videos/{videoId}/review` | Treinador | Marca como revisado, com comentário opcional: `{ "feedback": "Desça mais o quadril." }` |

`POST /me/videos`:

```json
{ "exerciseId": "0193f7...", "note": "Senti o joelho na descida", "contentType": "video/mp4", "sizeBytes": 48211337, "durationSeconds": 42 }
```

Resposta `201`:

```json
{
  "data": {
    "video": { "id": "0193fa00-...", "status": "UPLOADING", "...": "mesmo formato do item abaixo" },
    "upload": {
      "partSizeBytes": 8388608,
      "parts": [ { "partNumber": 1, "url": "https://..." }, { "partNumber": 2, "url": "https://..." } ],
      "receivedParts": [],
      "expiresAt": "2026-12-06T13:00:00Z"
    }
  }
}
```

O app envia cada parte com `PUT` na URL dela (o corpo é o pedaço do arquivo, `partSizeBytes` bytes; a última parte leva o resto). `GET /me/videos/{videoId}/upload` devolve o mesmo objeto `upload`, com `receivedParts` listando os números das partes que já chegaram: o app envia só as que faltam. As URLs valem 1 hora. `POST /me/videos/{videoId}/complete` (sem corpo) junta as partes; parte faltando é `409 VIDEO_UPLOAD_INCOMPLETE` com `details[].missingParts`; tamanho acima do declarado ou do limite é `413 FILE_TOO_LARGE` e formato diferente de MP4/MOV é `415 UNSUPPORTED_MEDIA_TYPE` (nos dois casos o vídeo é descartado). Chamar `complete` ou `upload` num vídeo que já saiu de `UPLOADING` é `409 VIDEO_NOT_UPLOADING`.

Aluno sem vínculo ativo recebe `409 LINK_NOT_ACTIVE`; exercício que não existe ou não é visível ao aluno é `422` no campo `exerciseId`; acima do limite de 24 horas, `429 VIDEO_DAILY_LIMIT` com `details[0].retryAfterSeconds`; duração ou tamanho acima do limite, `422` no campo (`durationSeconds`, `sizeBytes`).

Item da lista e detalhe:

```json
{
  "id": "0193fa00-...",
  "student": { "id": "0193a1...", "name": "Lucas Andrade" },
  "exercise": { "id": "0193f7...", "name": "Agachamento livre" },
  "note": "Senti o joelho na descida",
  "status": "REVIEWED",
  "durationSeconds": 42,
  "sizeBytes": 48211337,
  "createdAt": "2026-12-06T12:00:00Z",
  "submittedAt": "2026-12-06T12:01:10Z",
  "reviewedAt": "2026-12-06T18:30:00Z",
  "feedback": "Desça mais o quadril.",
  "playbackUrl": "https://..."
}
```

`playbackUrl` só vem no detalhe (na lista é `null`), com o vídeo `PENDING_REVIEW` ou `REVIEWED`; vale 1 hora e aceita `Range`, então o player começa a tocar antes de baixar tudo. O treinador vê os vídeos que os alunos enviaram a ele enquanto o vínculo está ativo; sem vínculo, `404`. O aluno vê todos os dele. Vídeo ainda `UPLOADING` não aparece para o treinador (`404` no detalhe e no `review`). Revisar de novo troca o comentário e mantém o primeiro `reviewedAt`.

**Desempenho e histórico.** A tabela `athlete_videos` é particionada por mês do envio (`created_at`), com índices por treinador e por aluno em cada partição; o job `videos-partitions` cria as partições dos próximos meses com antecedência. Listas usam cursor por `(createdAt, id)` e o filtro `month` lê só a partição daquele mês. Os arquivos ficam no armazenamento com o prefixo `videos/AAAA/MM/`; em produção, uma regra de ciclo de vida do bucket move os vídeos para classes mais baratas com a idade (`docs/operations/production.md`), então vídeos antigos podem levar um pouco mais para começar a tocar.

Notificações: `VIDEO_SUBMITTED` para o treinador quando o envio fecha e `VIDEO_REVIEWED` para o aluno na revisão; as duas seguem a categoria `messages` das preferências. `target`: `{ "screen": "VIDEO", "params": { "videoId": "..." } }`.

### WebSocket (`/v1/ws`)

Conexão autenticada com o token de acesso (enviado na abertura; a conexão é reaberta quando o token é renovado). Eventos do servidor para o cliente, todos com `{ "event": "...", "data": {...} }`:

| Evento | Quando | `data` |
| --- | --- | --- |
| `message.created` | Nova mensagem na conversa | O objeto de mensagem acima |
| `message.read` | O outro lado leu | `{ "conversationId", "upToMessageId", "readAt" }` |
| `notification.created` | Nova notificação | O objeto de notificação acima |
| `gamification.updated` | Semana fechada ou recalculada | O corpo de `GET /me/gamification` |
| `mesocycle.assigned` | Treinador ativou uma ficha | `{ "mesocycleId" }` |

**Versão atual (Sprint 8):** o token não vai na URL (que acaba em log). Depois de abrir, o cliente manda `{ "event": "auth", "data": { "accessToken": "..." } }` e recebe `{ "event": "auth.ok", "data": { "userId": "..." } }`; sem isso em 5 segundos, ou com token inválido ou expirado, a conexão é fechada com o código `4401` (o cliente renova o token e abre outra). Cada conexão pode mandar no máximo 20 mensagens a cada 10 segundos; acima disso fecha com `4429`. Cada evento vai só para os sockets dos usuários a quem ele diz respeito (na conversa, os dois participantes), então não há inscrição por sala. Os avisos atravessam as instâncias da API pelo `LISTEN/NOTIFY` do PostgreSQL. Hoje saem `message.created` (para os dois participantes, logo depois do commit; o reenvio do mesmo `messageId` não repete) e `message.read` (para quem enviou).

O WebSocket só **avisa**; a fonte da verdade continua sendo a API REST. Após reconectar, o cliente chama `GET /sync/pull` (mobile) ou refaz as listas visíveis (web) para recuperar o que perdeu.

## 10. Catálogo de erros e mapa de telas

### Códigos de erro

O cliente decide o comportamento pelo `error.code`. Novos códigos podem ser adicionados sem aviso; o cliente trata qualquer código desconhecido pelo status HTTP.

| HTTP | `code` | Quando |
| --- | --- | --- |
| 400 | `MALFORMED_REQUEST` | JSON inválido ou cabeçalho obrigatório ausente |
| 401 | `UNAUTHENTICATED` | Sem token |
| 401 | `TOKEN_EXPIRED` | Token de acesso expirou; o cliente chama `/auth/refresh` e repete |
| 401 | `INVALID_CREDENTIALS` | E-mail ou senha incorretos (mensagem genérica) |
| 401 | `REFRESH_REUSED` | Refresh já usado; exige novo login |
| 403 | `FORBIDDEN` | Papel sem permissão para a ação |
| 403 | `EMAIL_NOT_VERIFIED` | E-mail ainda não confirmado |
| 404 | `NOT_FOUND` | Não existe ou pertence a outro usuário |
| 409 | `IDEMPOTENCY_CONFLICT` | Mesma chave com corpo diferente |
| 409 | `EMAIL_ALREADY_EXISTS` | Cadastro com e-mail que já tem conta (comparado em minúsculas) |
| 409 | `ALREADY_LINKED` | Aluno já tem treinador ativo |
| 409 | `LINK_NOT_ACTIVE` | Ação exige vínculo ativo |
| 409 | `INVITE_USED` | Convite já utilizado |
| 409 | `CONSENT_VERSION_OUTDATED` | Aceite de uma versão de documento que não é mais a vigente; `details[0].currentVersion` |
| 409 | `CONSENT_NOT_REVOCABLE` | Tentativa de retirar o aceite dos termos ou da política (só com a exclusão da conta) |
| 409 | `EXERCISE_IN_USE` | Exercício em ficha ativa |
| 409 | `EXERCISE_NAME_TAKEN` | Nome duplicado na biblioteca do dono |
| 409 | `ACTIVE_SESSION_EXISTS` | Já há uma sessão ativa do aluno |
| 409 | `SESSION_EDIT_WINDOW_EXPIRED` | Passaram mais de 24 horas da finalização |
| 409 | `SESSION_NOT_IN_PROGRESS` | Pular, trocar ou finalizar uma sessão que já foi finalizada |
| 409 | `MESOCYCLE_NOT_EDITABLE` | Tentativa de editar ficha que não é `DRAFT` |
| 409 | `MESOCYCLE_INVALID_TRANSITION` | Mudança de estado proibida: arquivar rascunho que nunca foi ativado, ativar ficha arquivada ou excluir ficha que não é `DRAFT` |
| 409 | `VERSION_CONFLICT` | Rascunho alterado por outra aba ou dispositivo depois da leitura; recarregue antes de salvar |
| 409 | `VIDEO_NOT_UPLOADING` | O vídeo já saiu de `UPLOADING`: não aceita mais partes nem `complete` |
| 409 | `VIDEO_UPLOAD_INCOMPLETE` | `complete` com partes faltando; `details[0].missingParts` |
| 410 | `INVITE_EXPIRED` | Convite passou de 7 dias |
| 410 | `INVITE_REVOKED` | Convite revogado |
| 410 | `LINK_TOKEN_INVALID` | Link de verificação de e-mail ou de redefinição de senha inexistente, vencido ou já usado |
| 413 | `FILE_TOO_LARGE` | Arquivo acima do limite (10 MB; vídeo, `videoMaxBytes`); `details[0].maxBytes` |
| 413 | `PAYLOAD_TOO_LARGE` | Corpo da requisição acima de 1 MiB |
| 415 | `UNSUPPORTED_MEDIA_TYPE` | Tipo de arquivo não aceito |
| 422 | `VALIDATION_ERROR` | Campo inválido; `details` lista os campos |
| 429 | `DATA_EXPORT_TOO_SOON` | Nova exportação antes do intervalo; `details[0].retryAfterSeconds` |
| 429 | `VIDEO_DAILY_LIMIT` | Aluno passou de `videoDailyLimit` vídeos em 24 horas; `details[0].retryAfterSeconds` |
| 423 | `ACCOUNT_LOCKED` | 5 falhas de login seguidas; `details[0].retryAfterSeconds` |
| 426 | `UPDATE_REQUIRED` | Versão do app abaixo da mínima da plataforma; `details[0].minVersion` e `details[0].updateUrl` |
| 429 | `RATE_LIMITED` | Muitas requisições; `Retry-After` e `details[0].retryAfterSeconds` |
| 500 | `INTERNAL_ERROR` | Falha inesperada; use `traceId` para suporte |
| 503 | `SERVICE_UNAVAILABLE` | Manutenção; tente mais tarde |

### Mapa de telas para endpoints

Coluna "Chamadas" mostra o que cada tela do protótipo consome ao abrir ou ao agir.

| Tela | Plataforma | Chamadas |
| --- | --- | --- |
| Login, cadastro, recuperar senha | Web e mobile | `/auth/*`, `GET /me` |
| Convite (modal) | Web | `POST /invites`, `GET /invites`, `POST /invites/{id}/regenerate`, `DELETE /invites/{id}` |
| Aceitar convite | Mobile | `GET /invites/resolve`, `POST /invites/accept` |
| Dashboard | Web | `GET /dashboard`, `GET /sessions/timeline` |
| Meus alunos | Web | `GET /students` |
| Perfil do aluno: Visão Geral | Web | `GET /students/{id}`, `PUT /students/{id}/notes`, `GET /students/{id}/gamification` |
| Perfil do aluno: Ficha Atual | Web | `GET /mesocycles?studentId=&status=ACTIVE`, `POST /mesocycles/{id}/clone` |
| Perfil do aluno: Evolução | Web | `GET /students/{id}/progress` |
| Perfil do aluno: Anamnese | Web | `GET` e `PUT /students/{id}/anamnesis` |
| Perfil do aluno: Histórico | Web | `GET /mesocycles?studentId=`, `GET /students/{id}/body-measurements`, `GET /students/{id}/load-progression` |
| Construtor de fichas | Web | `GET /exercises`, `GET /catalog/*`, `GET /templates`, `POST` e `PUT /mesocycles`, `POST /mesocycles/{id}/activate`, `POST /templates` |
| Timeline e auditoria | Web | `GET /sessions/timeline`, `GET /sessions/{id}/audit` |
| Biblioteca | Web | `GET /exercises`, `DELETE /exercises/{id}` |
| Novo exercício | Web | `POST /files/uploads`, `POST /files/{id}/complete`, `POST /exercises`, `PUT /exercises/{id}/alternatives` |
| Gamificação (carteira) | Web | `GET /gamification/portfolio` |
| Mensagens e arquivos | Web | `/conversations/*`, `/students/{id}/files`, WebSocket |
| Início do aluno | Mobile e web do aluno | `GET /me/workouts/today`, `GET /me/gamification` |
| Meus treinos | Mobile | `GET /me/workouts`, `GET /me/workouts/{id}` |
| Treino ativo e sumário | Mobile | `GET /me/mesocycle/active` (offline), `POST /sync/push`, `GET /exercises/{id}/alternatives` |
| Evolução | Mobile | `GET /me/progress`, `GET /me/sessions`, `GET /me/sessions/{id}` |
| Treinador (chat e arquivos) | Mobile | `GET /me/trainer`, `/conversations/*`, `GET /me/shared-files`, `GET /files/{id}/download-url`, WebSocket |
| Gamificação do aluno | Mobile | `GET /me/gamification`, `GET /me/badges`, `GET /me/gamification/weeks/{weekStart}`, `GET /me/gamification/confirmations` |
| Perfil e configurações | Mobile | `GET` e `PATCH /me`, `/me/preferences`, `POST /me/body-measurements`, `POST /me/data-export`, `DELETE /me` |
| Vídeos de técnica | Mobile | `GET /me/videos`, `POST /me/videos`, `PUT` nas URLs das partes, `POST /me/videos/{id}/complete`, `GET /me/videos/{id}` |
| Vídeos dos alunos | Web | `GET /videos`, `GET /videos/pending-count`, `GET /videos/{id}`, `POST /videos/{id}/review` |
| Notificações (sino) | Web e mobile | `GET /notifications`, `POST /notifications/read`, `GET /notifications/unread-count` |

### Pendências e decisões a confirmar

| Item | O que decidi | Impacto se mudar |
| --- | --- | --- |
| Edição de ficha ativa | Sempre via `clone` e nova ativação (RN05) | Se o treinador precisar ajustar "no lugar", haveria versão por sessão prescrita |
| Escrita da execução | Só por `/sync/push`, também online | Endpoints REST isolados exigiriam mais testes |
| Recálculo da semana corrente | Síncrono dentro de `SESSION_FINISH` | Se ficar lento, passar para job e confiar no evento de WebSocket (afeta RNF07) |
| Avaliações físicas na agenda | Fora desta versão (sem entidade) | Criar entidade e endpoints |
| Validade do token de acesso | 15 minutos | Ajustar conforme risco e experiência |
| Formato de erro | Formato próprio da seção 2 | Existe um padrão IETF para erros de API (Problem Details); não li a especificação, então confirme antes de adotá-lo |

A fonte final do contrato será a OpenAPI gerada pelo `fittrack-api`; este documento orienta o que implementar e deve ser atualizado quando a OpenAPI revelar divergências.
