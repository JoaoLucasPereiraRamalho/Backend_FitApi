import { Controller, Get, HttpCode, HttpStatus, Inject, Res } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { Public } from '../../shared-kernel/auth/index.js';
import { ApiData } from '../../shared-kernel/http/index.js';
import { CLOCK, type Clock } from '../clock-and-ids/index.js';
import { NoRateLimit } from '../rate-limit/index.js';
import { PrismaService } from './prisma.service.js';

type CheckStatus = 'ok' | 'down';

const HEALTH_REPORT = z.object({
  status: z.enum(['ok', 'down']),
  checks: z.object({ database: z.enum(['ok', 'down']) }),
  checkedAt: z.iso.datetime(),
});

export interface HealthReport {
  status: CheckStatus;
  checks: { database: CheckStatus };
  checkedAt: string;
}

/** O suficiente da resposta HTTP para trocar o status; serve para Fastify e Express. */
export interface StatusSettable {
  status(code: number): unknown;
}

/** GET /v1/health — público, para monitoramento. 503 quando o banco não responde. O envelope { data } vem do EnvelopeInterceptor. */
@Public()
@NoRateLimit()
@ApiTags('health')
@Controller('health')
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  @ApiOperation({ summary: 'Saúde do serviço (para monitoramento)' })
  @ApiData(200, 'Banco respondendo', HEALTH_REPORT)
  @ApiData(503, 'Banco fora do ar', HEALTH_REPORT)
  @Get()
  @HttpCode(HttpStatus.OK)
  async check(@Res({ passthrough: true }) reply: StatusSettable): Promise<HealthReport> {
    const database = await this.checkDatabase();
    if (database === 'down') reply.status(HttpStatus.SERVICE_UNAVAILABLE);
    return { status: database, checks: { database }, checkedAt: this.clock.now().toISOString() };
  }

  /** GET /v1/health/ready — pronto para receber tráfego (banco respondendo); usado pelo deploy. */
  @ApiOperation({ summary: 'Prontidão: o serviço e o banco respondem' })
  @ApiData(200, 'Pronto', HEALTH_REPORT)
  @ApiData(503, 'Banco fora do ar', HEALTH_REPORT)
  @Get('ready')
  @HttpCode(HttpStatus.OK)
  ready(@Res({ passthrough: true }) reply: StatusSettable): Promise<HealthReport> {
    return this.check(reply);
  }

  /** GET /v1/health/live — o processo está de pé; não toca no banco (reiniciar não resolve banco fora). */
  @ApiOperation({ summary: 'Vivacidade: o processo responde' })
  @ApiData(200, 'Processo de pé', z.object({ status: z.literal('ok') }))
  @Get('live')
  live(): { status: 'ok' } {
    return { status: 'ok' };
  }

  private async checkDatabase(): Promise<CheckStatus> {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return 'ok';
    } catch {
      return 'down';
    }
  }
}
