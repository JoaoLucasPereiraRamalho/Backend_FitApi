import { Controller, Get, HttpCode, HttpStatus, Inject, Res } from '@nestjs/common';
import { CLOCK, type Clock } from '../clock-and-ids/index.js';
import { PrismaService } from './prisma.service.js';

type CheckStatus = 'ok' | 'down';

export interface LivenessReport {
  status: 'ok';
  checkedAt: string;
}

export interface HealthReport {
  status: CheckStatus;
  checks: { database: CheckStatus };
  checkedAt: string;
}

/** O suficiente da resposta HTTP para trocar o status; serve para Fastify e Express. */
export interface StatusSettable {
  status(code: number): unknown;
}

/** Banco que não responde nesse tempo conta como fora do ar, para o monitor não ficar esperando. */
export const DATABASE_CHECK_TIMEOUT_MS = 2000;

/**
 * GET /v1/health — o processo está de pé (liveness); não consulta o banco, para a plataforma
 * não reiniciar a API quando o problema é o banco.
 * GET /v1/health/ready — pronto para atender: 503 quando o banco não responde. É a rota do
 * alerta de indisponibilidade e da espera pós-deploy. O envelope { data } vem do EnvelopeInterceptor.
 */
@Controller('health')
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  @Get()
  @HttpCode(HttpStatus.OK)
  live(): LivenessReport {
    return { status: 'ok', checkedAt: this.clock.now().toISOString() };
  }

  @Get('ready')
  @HttpCode(HttpStatus.OK)
  async ready(@Res({ passthrough: true }) reply: StatusSettable): Promise<HealthReport> {
    const database = await this.checkDatabase();
    if (database === 'down') reply.status(HttpStatus.SERVICE_UNAVAILABLE);
    return { status: database, checks: { database }, checkedAt: this.clock.now().toISOString() };
  }

  private async checkDatabase(): Promise<CheckStatus> {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<'down'>((resolve) => {
      timer = setTimeout(() => resolve('down'), DATABASE_CHECK_TIMEOUT_MS);
    });
    const query = this.prisma.$queryRaw`SELECT 1`.then(
      () => 'ok' as const,
      () => 'down' as const,
    );
    try {
      return await Promise.race([query, timeout]);
    } finally {
      clearTimeout(timer);
    }
  }
}
