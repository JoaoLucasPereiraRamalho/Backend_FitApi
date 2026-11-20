import { Injectable, type ExecutionContext } from '@nestjs/common';
import { ThrottlerGuard, type ThrottlerLimitDetail } from '@nestjs/throttler';
import { DomainError } from '../../shared-kernel/errors/index.js';

export class RateLimitedError extends DomainError {
  constructor(retryAfterSeconds: number) {
    super('RATE_LIMITED', 'Muitas requisições; tente de novo em instantes.', [
      { retryAfterSeconds },
    ]);
  }
}

/**
 * ThrottlerGuard com o erro no formato da API. O cabeçalho Retry-After (segundos) já sai do
 * guard original antes do erro; os mesmos segundos vão em details[0].retryAfterSeconds.
 */
@Injectable()
export class RateLimitGuard extends ThrottlerGuard {
  protected override throwThrottlingException(
    _context: ExecutionContext,
    detail: ThrottlerLimitDetail,
  ): Promise<void> {
    throw new RateLimitedError(Math.max(1, Math.ceil(detail.timeToBlockExpire)));
  }
}
