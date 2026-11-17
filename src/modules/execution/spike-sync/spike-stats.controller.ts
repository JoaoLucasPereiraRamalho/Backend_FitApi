import { Controller, Get, Param } from '@nestjs/common';
import { z } from 'zod';
import { UnitOfWork } from '../../../platform/database/index.js';
import { NotFoundError } from '../../../shared-kernel/errors/index.js';
import { ZodValidationPipe } from '../../../shared-kernel/http/index.js';

export interface SessionStats {
  sessionId: string;
  status: string;
  sets: number;
  distinctSlots: number;
}

/**
 * Contagem do que o servidor gravou numa sessão, para o teste de queda de rede (FT-5, Parte 4).
 * distinctSlots conta posições (exercício prescrito, número da série, extra); sets maior que
 * distinctSlots é série duplicada. Só na branch spike/sync.
 */
@Controller('spike/sync')
export class SpikeStatsController {
  constructor(private readonly uow: UnitOfWork) {}

  @Get('sessions/:sessionId/stats')
  async stats(
    @Param('sessionId', new ZodValidationPipe(z.uuid())) sessionId: string,
  ): Promise<SessionStats> {
    return this.uow.run(async (tx) => {
      const session = await tx.executedSession.findUnique({ where: { id: sessionId } });
      if (!session) throw new NotFoundError('Sessão não encontrada.');
      const sets = await tx.executedSet.findMany({
        where: { sessionId },
        select: { prescribedItemId: true, setNumber: true, isExtra: true },
      });
      const slots = new Set(sets.map((s) => `${s.prescribedItemId}:${s.setNumber}:${s.isExtra}`));
      return { sessionId, status: session.status, sets: sets.length, distinctSlots: slots.size };
    });
  }
}
