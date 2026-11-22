import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../../platform/clock-and-ids/index.js';
import { UnitOfWork } from '../../../platform/database/index.js';
import type { LocalDate } from '../../../shared-kernel/types/index.js';
import { IdentityQueries } from '../../identity/index.js';
import type { TrainingDay } from '../domain/model.js';
import { isValidTrainingDay } from '../domain/valid-training-day.js';
import {
  GAMIFICATION_REPOSITORY,
  type GamificationRepository,
} from './ports/gamification.repository.js';
import { SESSION_FACTS_SOURCE, type SessionFactsSource } from './ports/session-facts.port.js';
import { validDayRulesOf } from './rules.js';

/**
 * Aplica a RN06 a um dia local do aluno: lê as sessões finalizadas daquele dia e grava o
 * resultado. Só depende dos fatos, então rodar de novo dá o mesmo dia; sem sessão, o dia sai.
 */
@Injectable()
export class RecordTrainingDayUseCase {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(GAMIFICATION_REPOSITORY) private readonly store: GamificationRepository,
    @Inject(SESSION_FACTS_SOURCE) private readonly facts: SessionFactsSource,
    private readonly identity: IdentityQueries,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(studentId: string, localDate: LocalDate): Promise<TrainingDay | null> {
    const rules = validDayRulesOf(await this.identity.getGamificationSettings());
    return this.uow.run(async (tx) => {
      await this.store.lockStudent(tx, studentId);
      const sessions = await this.facts.factsOf(tx, studentId, { from: localDate, to: localDate });
      const day = sessions.length > 0 ? isValidTrainingDay(localDate, sessions, rules) : null;
      await this.store.saveDay(tx, studentId, localDate, day, this.clock.now());
      return day;
    });
  }
}
