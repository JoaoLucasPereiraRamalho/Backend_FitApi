import { applyDecorators } from '@nestjs/common';
import { SkipThrottle, Throttle } from '@nestjs/throttler';

const MINUTE_MS = 60_000;

/** Limite de toda rota, por IP e por rota. */
export const DEFAULT_RATE_LIMIT = { limit: 100, ttl: MINUTE_MS };

/**
 * Limites mais rígidos nas rotas de auth, por IP. O login também tem o bloqueio da conta após
 * 5 senhas erradas; aqui o alvo é quem testa muitas contas a partir do mesmo endereço.
 */
export const AUTH_RATE_LIMITS = {
  login: { limit: 10, ttl: MINUTE_MS },
  /** Cadastro e pedidos que disparam e-mail (verificação, redefinição de senha). */
  emailSending: { limit: 5, ttl: 15 * MINUTE_MS },
  /** Uso dos links recebidos por e-mail. */
  linkUse: { limit: 10, ttl: 15 * MINUTE_MS },
} as const;

/** Convites: criação pelo treinador (pode mandar e-mail) e consulta pública do link ou código. */
export const INVITE_RATE_LIMITS = {
  creation: { limit: 20, ttl: 60 * MINUTE_MS },
  lookup: { limit: 20, ttl: 15 * MINUTE_MS },
} as const;

export const LoginRateLimit = () => Throttle({ default: AUTH_RATE_LIMITS.login });
export const EmailSendingRateLimit = () => Throttle({ default: AUTH_RATE_LIMITS.emailSending });
export const LinkUseRateLimit = () => Throttle({ default: AUTH_RATE_LIMITS.linkUse });
export const InviteCreationRateLimit = () => Throttle({ default: INVITE_RATE_LIMITS.creation });
export const InviteLookupRateLimit = () => Throttle({ default: INVITE_RATE_LIMITS.lookup });

/** Rotas chamadas por monitores a cada minuto (saúde). */
export const NoRateLimit = () => applyDecorators(SkipThrottle());
