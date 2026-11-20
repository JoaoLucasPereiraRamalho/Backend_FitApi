import { Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import { DEFAULT_RATE_LIMIT } from './rate-limits.js';

/**
 * Contagem em memória, por instância: basta enquanto a API roda em uma instância (homologação
 * no Render). Com mais de uma, trocar o storage por um compartilhado.
 */
@Module({
  imports: [ThrottlerModule.forRoot({ throttlers: [{ name: 'default', ...DEFAULT_RATE_LIMIT }] })],
  exports: [ThrottlerModule],
})
export class RateLimitModule {}
