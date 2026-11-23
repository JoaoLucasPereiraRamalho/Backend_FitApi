import type { TransactionContext, UnitOfWork } from '../../../platform/database/index.js';
import type { LocalDate } from '../../../shared-kernel/types/index.js';
import type { ExerciseQueries } from '../../library/index.js';
import type {
  FinishedSessionRow,
  SessionFactsReader,
} from '../application/ports/session-facts.reader.js';
import { SessionFactsQuery } from '../application/session-facts.query.js';

const STUDENT = '00000000-0000-7000-8000-000000000003';
const DEADLIFT = '00000000-0000-7000-9000-000000000010';
const CURL = '00000000-0000-7000-9000-000000000011';
const at = new Date('2026-11-18T21:00:00Z');

const row: FinishedSessionRow = {
  sessionId: '00000000-0000-7000-a000-000000000001',
  localDate: '2026-11-18' as LocalDate,
  timezone: 'America/Sao_Paulo',
  finishedAt: at,
  receivedAt: at,
  durationSeconds: 2700,
  completedSets: 6,
  prescribedSets: 8,
  volumeKg: 3000,
  sets: [
    { setId: 'set-1', exerciseId: DEADLIFT, loadKg: 180, reps: 3, completedAt: at },
    { setId: 'set-2', exerciseId: CURL, loadKg: 20, reps: 12, completedAt: at },
  ],
};

describe('fatos das sessões para a gamificação', () => {
  it('passa a transação de quem chama e só leva as séries de exercícios com badgeKey', async () => {
    const tx = {} as TransactionContext;
    const reader: SessionFactsReader = {
      finishedOf: vi.fn().mockResolvedValue([row]),
      studentsWithFinished: vi.fn(),
    };
    const exercises = {
      badgeKeys: vi.fn().mockResolvedValue(new Map([[DEADLIFT, 'DEADLIFT']])),
    } as unknown as ExerciseQueries;
    const range = { from: '2026-11-16' as LocalDate, to: '2026-11-22' as LocalDate };

    const facts = await new SessionFactsQuery(reader, exercises, {} as UnitOfWork).factsOf(
      tx,
      STUDENT,
      range,
    );

    expect(reader.finishedOf).toHaveBeenCalledWith(tx, STUDENT, range);
    expect(exercises.badgeKeys).toHaveBeenCalledWith([DEADLIFT, CURL]);
    expect(facts).toEqual([
      {
        sessionId: row.sessionId,
        localDate: '2026-11-18',
        timezone: 'America/Sao_Paulo',
        finishedAt: at,
        receivedAt: at,
        durationSeconds: 2700,
        completedSets: 6,
        prescribedSets: 8,
        volumeKg: 3000,
        strengthSets: [
          { setId: 'set-1', exerciseBadgeKey: 'DEADLIFT', loadKg: 180, reps: 3, completedAt: at },
        ],
      },
    ]);
  });
});
