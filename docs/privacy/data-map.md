# Mapa de dados pessoais e política de retenção

Inventário dos dados pessoais tratados pelo FitTrack Pro, com finalidade, base legal (LGPD), quem acessa e por quanto tempo ficam. Implementação técnica: **precisa de revisão jurídica antes do beta**.

Controlador: o FitTrack Pro. Titulares: treinadores e alunos. Operadores: provedor de hospedagem da API, do banco e do armazenamento (Render e o serviço S3-compatível) e o serviço de push do Expo.

## 1. Inventário

| Dado | Onde fica | Categoria | Finalidade | Base legal | Quem acessa | Retenção |
| --- | --- | --- | --- | --- | --- | --- |
| Nome, e-mail, fuso, unidade de carga | `users` | Comum | Conta e comunicação de serviço | Execução de contrato (art. 7º, V) | Titular; treinador vinculado vê o nome do aluno | Enquanto a conta existir |
| Hash da senha (Argon2id) | `users.password_hash` | Segredo | Autenticação | Execução de contrato | Ninguém (só verificação) | Até a exclusão |
| CREF e especialidades | `trainer_profiles` | Comum | Identificar o profissional para o aluno | Execução de contrato | Aluno convidado ou vinculado | Até a exclusão |
| Nascimento, altura, objetivo, nível | `student_profiles` | Comum | Prescrição | Execução de contrato | Aluno e treinador vinculado | Até a exclusão |
| Anamnese (saúde, estilo de vida, histórico) | `anamneses`, `anamnesis_versions` (saúde cifrada com AES-256-GCM) | **Sensível** (saúde) | Prescrição segura | Consentimento específico (art. 11, I) | Aluno e treinador vinculado; toda leitura do treinador é registrada | Até a exclusão ou retirada do consentimento |
| Medidas corporais | `body_measurements` | **Sensível** | Acompanhar evolução | Consentimento específico | Aluno e treinador vinculado (leitura registrada) | Até a exclusão |
| Arquivos de saúde do aluno | `files`, `student_files` + armazenamento | **Sensível** | Exames e fotos para o treinador | Consentimento específico | Aluno e treinador vinculado (leitura registrada) | Até a exclusão |
| Registro de leituras dos dados de saúde | `health_data_access_log` | Comum | Transparência ao aluno (art. 18, VII) | Obrigação legal / legítimo interesse | Aluno | Até a exclusão do aluno |
| Treinos executados, séries, RPE, observações | `executed_sessions`, `executed_items`, `executed_sets` | Comum | Registro do treino, evolução, gamificação | Execução de contrato | Aluno e treinador vinculado | Até a exclusão (anonimizados depois dela) |
| Fichas e templates | `mesocycles`, `prescribed_*`, `templates` | Comum | Prescrição | Execução de contrato | Aluno e treinador | Fichas ficam com o aluno; templates até a exclusão do treinador |
| Sequência, semanas e badges | `gamification_states`, `week_progress`, `training_days`, `student_badges` | Comum | Gamificação | Execução de contrato | Aluno; treinador só lê | Até a exclusão (anonimizados depois) |
| Mensagens e anexos do chat | `conversations`, `messages`, `files` | Comum | Comunicação treinador–aluno | Execução de contrato | Os dois participantes | Até a exclusão de quem escreveu (o texto vira aviso de remoção) |
| Anotações do treinador sobre o aluno | `trainer_notes` | Comum | Acompanhamento profissional | Legítimo interesse do treinador | Só o treinador | Até a exclusão de qualquer um dos dois |
| Convites (código, e-mail do convidado) | `invites` | Comum | Vincular aluno | Procedimentos preliminares (art. 7º, V) | Treinador | Pendentes até expirar; e-mail apagado ao cancelar na exclusão |
| Consentimentos e versões aceitas | `consents` | Comum | Prova do aceite (art. 8º, § 2º) | Obrigação legal | Titular | **Mantidos após a exclusão** (registro mínimo) |
| Sessões de login (cliente, user agent, datas) | `login_sessions`, `refresh_tokens` | Comum | Segurança da conta | Legítimo interesse | Titular (lista de sessões) | **90 dias** depois de encerrada ou vencida |
| Links de verificação e redefinição | `user_tokens` (só o hash) | Segredo | Verificar e-mail, trocar senha | Execução de contrato | Ninguém | **30 dias** depois de usado ou vencido |
| Aparelhos (token de push, plataforma, versão) | `devices` | Comum | Enviar push | Execução de contrato | Ninguém (só o envio) | Até sair da conta, trocar de conta no aparelho ou excluir |
| Preferências de notificação | `notification_preferences` | Comum | Respeitar o que o titular escolheu | Execução de contrato | Titular | Até a exclusão |
| Vídeos de técnica (gravação do aluno se exercitando, observação, comentário do treinador) | `athlete_videos` (particionada por mês) + armazenamento (`videos/`) | Comum (imagem do titular) | Análise da técnica pelo treinador | Execução de contrato | Aluno e o treinador do vínculo no envio, enquanto o vínculo existir | Até o aluno apagar ou excluir a conta; envio incompleto, `videoUploadExpiresHours` (24 h) |
| Notificações | `notifications` | Comum | Avisos no app | Execução de contrato | Titular | Lidas: **180 dias**; não lidas até a exclusão |
| Chaves de idempotência da sincronização | `synced_mutations` | Comum | Não duplicar treino enviado de novo | Execução de contrato | Ninguém | Até a exclusão (revisar após o beta) |
| Exportações de dados | `data_exports` + arquivo no armazenamento | Contém tudo acima | Direito de acesso e portabilidade (art. 18, II e V) | Obrigação legal | Titular, por URL assinada de 15 min | **7 dias** depois de pronta |
| Eventos internos (outbox) | `outbox_events` (só ids e fatos) | Comum | Entrega de efeitos entre módulos | Execução de contrato | Ninguém | Mantidos (revisar após o beta) |
| Logs da aplicação | Render (stdout) | Comum, sem dado sensível | Operação e segurança | Legítimo interesse | Equipe técnica | Conforme o plano do Render; senha, token, e-mail, anamnese, medidas e texto de mensagem são removidos (`platform/logging/redaction.ts`) |
| Erros nos clientes | Sentry (quando ligado) | Comum, sem dado pessoal | Corrigir falhas | Legítimo interesse | Equipe técnica | Conforme o plano do Sentry; dados pessoais removidos antes do envio |

## 2. Direitos do titular

| Direito (art. 18) | Como |
| --- | --- |
| Confirmação e acesso | `GET /me/consents`, `GET /me/privacy/access-log` e a exportação |
| Portabilidade | `POST /me/data-export` (JSON) |
| Correção | Telas de perfil, anamnese e medidas |
| Revogação do consentimento | `DELETE /me/consents/{type}` (saúde e comunicação) |
| Eliminação | `DELETE /me`, com 7 dias de arrependimento (`accountDeletionGraceDays`) |
| Informação sobre compartilhamento | Política de privacidade e registro de leituras dos dados de saúde |

## 3. Limpeza automática

Os prazos vêm de `system_settings` e podem ser ajustados sem deploy.

| Job (worker) | Quando | O que apaga | Parâmetros |
| --- | --- | --- | --- |
| `identity-retention` | Todo dia, 03:15 UTC | Sessões encerradas ou vencidas, links de e-mail usados ou vencidos, exportações vencidas (arquivo e linha) | `retentionSessionsDays` (90), `retentionUserTokensDays` (30) |
| `notifications-retention` | Todo dia, 03:45 UTC | Notificações lidas antigas | `retentionReadNotificationsDays` (180) |
| `videos-upload-cleanup` | De hora em hora | Envios de vídeo parados (as partes no armazenamento e a linha) | `videoUploadExpiresHours` (24) |
| `account-deletion` | De hora em hora | Contas com o prazo de arrependimento vencido (ver `API.md`, "Exclusão da conta") | `accountDeletionGraceDays` (7) |
| `files-cleanup` | De hora em hora | Envios não confirmados há mais de 24 h | — |

## 4. Backups

- **Banco:** backups diários automáticos do PostgreSQL gerenciado do Render, com a retenção do plano contratado (confirmar no painel ao criar a produção). Os dados de saúde vão cifrados no backup, porque a cifra é na aplicação; as chaves (`FIELD_ENCRYPTION_KEYS`) ficam só nas variáveis de ambiente, fora do backup.
- **Armazenamento:** o bucket de arquivos não tem backup próprio nesta versão; a perda de um objeto afeta só aquele arquivo.
- **Exclusão e backups:** uma conta excluída continua nos backups até eles expirarem pela retenção do plano. Se um backup for restaurado, o job `account-deletion` não repete a exclusão sozinho; a restauração precisa reaplicar as exclusões feitas depois da data do backup (lista: `users` com `deletedAt` posterior a ela, guardada antes de restaurar).

### Teste de restauração (fazer em homologação e registrar aqui)

1. No painel do Render, criar um banco novo a partir do backup mais recente da homologação.
2. Apontar uma cópia da API para ele (`DATABASE_URL`) e rodar `pnpm prisma migrate status` (nenhuma migração pendente).
3. Conferir: login de uma conta de teste, `GET /v1/health`, a anamnese de um aluno decifrando (chaves corretas) e a contagem de linhas das tabelas principais contra a origem.
4. Anotar data, backup usado, tempo até a API responder e problemas encontrados.

| Data | Backup | Tempo | Resultado |
| --- | --- | --- | --- |
| _pendente_ | | | |
