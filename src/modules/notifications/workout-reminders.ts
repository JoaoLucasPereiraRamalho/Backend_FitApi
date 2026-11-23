import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../platform/clock-and-ids/index.js';
import type { RecurringJob } from '../../platform/queue/index.js';
import { localDateOf, localMinuteOfDay, weekdayOf } from '../../shared-kernel/time/index.js';
import { IdentityQueries } from '../identity/index.js';
import { Notifier } from './notifier.js';

const BATCH = 200;
/** Depois disto o lembrete do dia não sai mais (o job pode ter ficado parado). */
const LATE_WINDOW_MINUTES = 120;

const minutesOf = (time: string) => {
  const [hour, minute] = time.split(':').map(Number);
  return (hour ?? 0) * 60 + (minute ?? 0);
};

/** Se o lembrete vale agora: dia marcado e entre o horário escolhido e duas horas depois. */
export function reminderDue(
  reminder: { time: string; weekdays: readonly string[] },
  local: { weekday: string; minute: number },
): boolean {
  const start = minutesOf(reminder.time);
  return (
    reminder.weekdays.includes(local.weekday) &&
    local.minute >= start &&
    local.minute < start + LATE_WINDOW_MINUTES
  );
}

/**
 * Lembrete de treino no horário escolhido pelo aluno, nos dias marcados (no fuso dele), no máximo
 * um por dia. Vira notificação no app e push; o horário silencioso é conferido na push.
 */
@Injectable()
export class WorkoutReminders {
  constructor(
    private readonly identity: IdentityQueries,
    private readonly notifier: Notifier,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(): Promise<number> {
    const now = this.clock.now();
    let sent = 0;
    let after: string | null = null;
    for (;;) {
      const page = await this.identity.reminderCandidates(after, BATCH);
      for (const candidate of page) {
        const today = localDateOf(now, candidate.timezone);
        const local = {
          weekday: weekdayOf(today),
          minute: localMinuteOfDay(now, candidate.timezone),
        };
        if (!reminderDue(candidate, local)) continue;
        if (!(await this.identity.markReminderSent(candidate.userId, today))) continue;
        await this.notifier.notify({
          userId: candidate.userId,
          type: 'WORKOUT_REMINDER',
          title: 'Hora do treino',
          body: 'Seu treino de hoje está esperando por você.',
          target: { screen: 'HOME' },
        });
        sent += 1;
      }
      if (page.length < BATCH) return sent;
      after = page.at(-1)?.userId ?? null;
    }
  }
}

/** A cada 15 minutos: cada aluno recebe o lembrete quando chega o horário dele. */
@Injectable()
export class WorkoutReminderJob implements RecurringJob {
  readonly name = 'workout-reminder';
  readonly cron = '*/15 * * * *';

  constructor(private readonly reminders: WorkoutReminders) {}

  run(): Promise<number> {
    return this.reminders.execute();
  }
}
