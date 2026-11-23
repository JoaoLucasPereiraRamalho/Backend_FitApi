import type { MailMessage } from '../../platform/mail/index.js';

export const EMAIL_VERIFICATION_TTL_HOURS = 24;
export const PASSWORD_RESET_TTL_MINUTES = 60;

// Os links abrem o painel web do treinador. O app do aluno ganha o deep link no cadastro de aluno.

export function emailVerificationMessage(
  to: { name: string; email: string },
  webAppUrl: string,
  token: string,
): MailMessage {
  const actionUrl = `${webAppUrl}/verificar-email?token=${encodeURIComponent(token)}`;
  return {
    template: 'email-verification',
    to: to.email,
    subject: 'Confirme seu e-mail no FitTrack',
    actionUrl,
    text: [
      `Olá, ${to.name}.`,
      '',
      'Para confirmar seu e-mail no FitTrack, abra o link abaixo:',
      actionUrl,
      '',
      `O link vale por ${EMAIL_VERIFICATION_TTL_HOURS} horas e só pode ser usado uma vez.`,
      'Se você não criou uma conta, ignore este e-mail.',
    ].join('\n'),
  };
}

export function passwordResetMessage(
  to: { name: string; email: string },
  webAppUrl: string,
  token: string,
): MailMessage {
  const actionUrl = `${webAppUrl}/redefinir-senha?token=${encodeURIComponent(token)}`;
  return {
    template: 'password-reset',
    to: to.email,
    subject: 'Redefinição de senha do FitTrack',
    actionUrl,
    text: [
      `Olá, ${to.name}.`,
      '',
      'Recebemos um pedido para redefinir a sua senha. Para escolher uma nova, abra o link:',
      actionUrl,
      '',
      `O link vale por ${PASSWORD_RESET_TTL_MINUTES} minutos e só pode ser usado uma vez.`,
      'Ao redefinir, todas as sessões abertas são encerradas.',
      'Se você não pediu, ignore este e-mail: a senha atual continua valendo.',
    ].join('\n'),
  };
}

/** Sem link de download no e-mail: o arquivo só sai por URL assinada curta, de dentro da conta. */
export function dataExportReadyMessage(
  to: { name: string; email: string },
  role: 'TRAINER' | 'STUDENT',
  webAppUrl: string,
  expiresAt: Date,
): MailMessage {
  const actionUrl =
    role === 'TRAINER' ? `${webAppUrl}/configuracoes` : 'fittrack://perfil/privacidade';
  const until = expiresAt.toISOString().slice(0, 10).split('-').reverse().join('/');
  return {
    template: 'data-export-ready',
    to: to.email,
    subject: 'Sua exportação de dados do FitTrack está pronta',
    actionUrl,
    text: [
      `Olá, ${to.name}.`,
      '',
      'O arquivo com os seus dados está pronto. Para baixar, entre na sua conta e abra Privacidade:',
      actionUrl,
      '',
      `O arquivo fica disponível até ${until}.`,
      'Se você não pediu esta exportação, troque sua senha.',
    ].join('\n'),
  };
}

const formatDay = (instant: Date) =>
  instant.toISOString().slice(0, 10).split('-').reverse().join('/');

export function accountDeletionScheduledMessage(
  to: { name: string; email: string },
  scheduledFor: Date,
): MailMessage {
  return {
    template: 'account-deletion-scheduled',
    to: to.email,
    subject: 'Exclusão da sua conta no FitTrack',
    actionUrl: '',
    text: [
      `Olá, ${to.name}.`,
      '',
      `Recebemos o pedido de exclusão da sua conta. Seus dados serão apagados em ${formatDay(scheduledFor)}.`,
      'Até lá, para desistir, entre na sua conta e cancele a exclusão em Privacidade.',
      'Se você não pediu, entre agora, cancele e troque sua senha.',
    ].join('\n'),
  };
}

export function accountDeletedMessage(to: { name: string; email: string }): MailMessage {
  return {
    template: 'account-deleted',
    to: to.email,
    subject: 'Sua conta no FitTrack foi excluída',
    actionUrl: '',
    text: [
      `Olá, ${to.name}.`,
      '',
      'Sua conta foi excluída e os seus dados pessoais foram apagados ou anonimizados.',
      'Guardamos só o registro de que a conta existiu e dos consentimentos dados, como a lei pede.',
    ].join('\n'),
  };
}
