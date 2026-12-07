/**
 * Valores iniciais dos parâmetros de negócio (ERS 5.1 e 5.4), lidos de system_settings e expostos
 * em GET /config. O seed só cria a chave que falta: um valor já ajustado na base não é sobrescrito,
 * e alterá-lo não exige deploy.
 */
export const SYSTEM_SETTINGS_SEED = {
  weeklyGoalDays: 5,
  validDayMinCompletedSetsPercent: 50,
  validDayMinDurationMinutes: 15,
  lateSyncWindowDays: 7,
  // Aviso de sequência em risco (no máximo um por dia), a partir desta hora local e fora do
  // horário silencioso padrão; a preferência de cada aluno chega com as notificações (FT-52).
  streakAtRiskHour: 18,
  quietHoursStartHour: 22,
  quietHoursEndHour: 8,
  sessionEditWindowHours: 24,
  inviteExpiresInDays: 7,
  // Status do aluno (ERS): ACTIVE treinou nos últimos 3 dias, ALERT de 4 a 6 dias ou RPE alto
  // recente, INACTIVE com 7 dias ou mais sem treinar; e por quantos dias um vínculo encerrado
  // continua na lista de inativos do treinador.
  studentActiveMaxDays: 3,
  studentInactiveAfterDays: 7,
  highRpeAlertDays: 7,
  endedLinksVisibleDays: 90,
  sessionAutoCloseInactivityHours: 4,
  // RN03: 1RM estimado só com execuções válidas suficientes na janela, séries de até N repetições.
  oneRmMinExecutions: 3,
  oneRmWindowDays: 28,
  oneRmMaxReps: 10,
  suspiciousLoadIncreasePercent: 50,
  // Versão mínima do app (426 UPDATE_REQUIRED abaixo dela); a de cada plataforma vale quando o
  // app manda X-Platform. Os links levam à atualização (loja ou distribuição interna); vazio = sem link.
  minAppVersion: '1.0.0',
  minAppVersionAndroid: '1.0.0',
  minAppVersionIos: '1.0.0',
  appUpdateUrlAndroid: '',
  appUpdateUrlIos: '',
  // Bloqueio da conta após falhas seguidas de login (423 ACCOUNT_LOCKED).
  loginMaxFailedAttempts: 5,
  loginLockoutMinutes: 15,
  // Versão vigente dos textos legais; o cadastro grava o consentimento com ela (LGPD).
  termsOfUseVersion: '2026-11-01',
  privacyPolicyVersion: '2026-11-01',
  // LGPD: uma exportação dos dados por período, e por quantos dias o arquivo fica para baixar.
  dataExportCooldownHours: 24,
  dataExportRetentionDays: 7,
  // Prazo de arrependimento entre o pedido de exclusão da conta e a anonimização.
  accountDeletionGraceDays: 7,
  // Retenção (docs/privacy/data-map.md): sessões encerradas, links de e-mail e notificações lidas.
  retentionSessionsDays: 90,
  retentionUserTokensDays: 30,
  retentionReadNotificationsDays: 180,
  // Vídeos de técnica: duração e tamanho máximos, envios por aluno em 24 h e por quanto tempo um
  // envio em partes parado fica aberto antes de ser descartado.
  videoMaxDurationSeconds: 60,
  videoMaxBytes: 104857600,
  videoDailyLimit: 20,
  videoUploadExpiresHours: 24,
} as const satisfies Record<string, number | string>;
