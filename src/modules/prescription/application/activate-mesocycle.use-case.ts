import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../../platform/clock-and-ids/index.js';
import { UnitOfWork } from '../../../platform/database/index.js';
import { OutboxWriter } from '../../../platform/outbox/index.js';
import type { AuthenticatedUser } from '../../../shared-kernel/auth/index.js';
import { localDateOf } from '../../../shared-kernel/time/index.js';
import { MESOCYCLE_ACTIVATED, type MesocycleActivatedPayload } from '../domain/events.js';
import { planActivation } from '../domain/mesocycle.js';
import { MesocycleAccess } from './mesocycle-access.js';
import { MesocycleViews, type MesocycleView } from './mesocycle-view.js';
import { MESOCYCLE_REPOSITORY, type MesocycleRepository } from './ports/mesocycle.repository.js';
import { STUDENT_CALENDAR, type StudentCalendar } from './ports/student-calendar.port.js';

/**
 * POST /mesocycles/:id/activate. Numa transação só: arquiva a ficha ativa anterior do aluno,
 * ativa esta (início = hoje no fuso do aluno, se não houver data) e grava MesocycleActivated.
 * As duas linhas ficam travadas; o índice parcial garante um ativo por aluno mesmo em corrida.
 * Ativar de novo uma ficha ativa não muda nada nem gera outro evento.
 */
@Injectable()
export class ActivateMesocycleUseCase {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(MESOCYCLE_REPOSITORY) private readonly mesocycles: MesocycleRepository,
    private readonly access: MesocycleAccess,
    private readonly views: MesocycleViews,
    private readonly outbox: OutboxWriter,
    @Inject(STUDENT_CALENDAR) private readonly calendar: StudentCalendar,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(user: AuthenticatedUser, mesocycleId: string): Promise<MesocycleView> {
    const target = await this.access.assertCanManage(
      user,
      await this.uow.run((tx) => this.mesocycles.findById(tx, mesocycleId)),
    );
    const today = localDateOf(
      this.clock.now(),
      await this.calendar.timezoneOf(target.snapshot.studentId),
    );

    const activated = await this.uow.run(async (tx) => {
      const current = await this.mesocycles.findActiveForStudent(tx, target.snapshot.studentId);
      const mesocycle = await this.mesocycles.findByIdForUpdate(tx, mesocycleId);
      if (!mesocycle) return target;
      const now = this.clock.now();
      const { toArchive } = planActivation(mesocycle, current);
      if (!mesocycle.activate(now, today)) return mesocycle;
      if (toArchive) {
        toArchive.archive(now);
        await this.mesocycles.save(tx, toArchive);
      }
      await this.mesocycles.save(tx, mesocycle);
      const payload: MesocycleActivatedPayload = {
        mesocycleId: mesocycle.id,
        studentId: mesocycle.snapshot.studentId,
        ownerId: mesocycle.snapshot.ownerId,
        archivedMesocycleId: toArchive?.id ?? null,
      };
      await this.outbox.append(tx, { type: MESOCYCLE_ACTIVATED, payload });
      return mesocycle;
    });
    return this.views.detail(activated);
  }
}
