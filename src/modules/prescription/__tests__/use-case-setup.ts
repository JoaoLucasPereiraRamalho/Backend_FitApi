import { FixedClock, SequentialIdGenerator } from '../../../platform/clock-and-ids/index.js';
import type { TransactionContext, UnitOfWork } from '../../../platform/database/index.js';
import type { AuthenticatedUser } from '../../../shared-kernel/auth/index.js';
import { NotFoundError } from '../../../shared-kernel/errors/index.js';
import type { ExerciseCard, ExerciseQueries } from '../../library/index.js';
import type { LinkingQueries } from '../../linking/index.js';
import { MesocycleAccess } from '../application/mesocycle-access.js';
import type { MesocycleInput } from '../application/mesocycle-input.js';
import { MesocycleViews } from '../application/mesocycle-view.js';
import { InMemoryMesocycles } from './in-memory-mesocycles.js';

export const NOW = new Date('2026-11-21T12:00:00Z');
const uuid = (prefix: string, n: number) =>
  `00000000-0000-7000-${prefix}-${String(n).padStart(12, '0')}`;

export const trainer: AuthenticatedUser = { id: uuid('8000', 1), role: 'TRAINER', sessionId: 's' };
export const otherTrainer: AuthenticatedUser = { ...trainer, id: uuid('8000', 2) };
export const student: AuthenticatedUser = { ...trainer, id: uuid('8000', 3), role: 'STUDENT' };
export const loneStudent: AuthenticatedUser = { ...trainer, id: uuid('8000', 4), role: 'STUDENT' };

export const BASE_EXERCISE = uuid('9000', 1);
export const OWN_EXERCISE = uuid('9000', 2);
export const FOREIGN_EXERCISE = uuid('9000', 3);
export const ARCHIVED_EXERCISE = uuid('9000', 4);

const card = (
  id: string,
  name: string,
  ownerId: string | null,
  archived = false,
): ExerciseCard => ({
  id,
  name,
  thumbnailUrl: null,
  muscleGroup: { key: 'CHEST', label: 'Peito' },
  equipment: { key: 'BARBELL', label: 'Barra' },
  ownerId,
  archived,
});

/** Mundo de teste: treinador com um aluno vinculado, outro treinador e um aluno autônomo. */
export function prescriptionWorld() {
  const mesocycles = new InMemoryMesocycles();
  const links = new Map<string, string>([[student.id, trainer.id]]);
  const cards = new Map(
    [
      card(BASE_EXERCISE, 'Supino reto', null),
      card(OWN_EXERCISE, 'Remada no TRX', trainer.id),
      card(FOREIGN_EXERCISE, 'Exercício da Ana', otherTrainer.id),
      card(ARCHIVED_EXERCISE, 'Antigo', trainer.id, true),
    ].map((c) => [c.id, c]),
  );
  const uow = {
    run: <T>(work: (tx: TransactionContext) => Promise<T>) => work({} as TransactionContext),
  } as unknown as UnitOfWork;
  const linking = {
    assertTrainerOwnsStudent: (trainerId: string, studentId: string) =>
      links.get(studentId) === trainerId ? Promise.resolve() : Promise.reject(new NotFoundError()),
    isTrainerOf: (trainerId: string, studentId: string) =>
      Promise.resolve(links.get(studentId) === trainerId),
    activeTrainerOf: (studentId: string) => Promise.resolve(links.get(studentId) ?? null),
  } as unknown as LinkingQueries;
  const exercises = {
    cards: (ids: string[]) =>
      Promise.resolve(new Map([...cards].filter(([id]) => ids.includes(id)))),
  } as unknown as ExerciseQueries;
  const ids = new SequentialIdGenerator(Array.from({ length: 500 }, (_, i) => uuid('a000', i + 1)));
  return {
    mesocycles,
    links,
    uow,
    linking,
    exercises,
    ids,
    clock: new FixedClock(NOW),
    access: new MesocycleAccess(linking, exercises),
    views: new MesocycleViews(exercises),
  };
}

/** Corpo de POST/PUT com sessões e itens numerados na ordem. */
export function input(
  sessions: { name: string; exerciseIds: string[] }[] = [
    { name: 'Treino A', exerciseIds: [BASE_EXERCISE, OWN_EXERCISE] },
    { name: 'Treino B', exerciseIds: [BASE_EXERCISE] },
  ],
  name = 'Hipertrofia 8 semanas',
): MesocycleInput {
  return {
    name,
    focus: 'Hipertrofia',
    startsOn: '2026-11-23',
    endsOn: '2027-01-17',
    sessions: sessions.map((session, s) => ({
      name: session.name,
      subtitle: null,
      order: s + 1,
      items: session.exerciseIds.map((exerciseId, i) => ({
        exerciseId,
        order: i + 1,
        sets: 4,
        repsMin: 8,
        repsMax: 12,
        restSeconds: 90,
        cadence: '3010',
        note: null,
        group: null,
      })),
    })),
  };
}
