import { NotFoundError } from '../../../shared-kernel/errors/index.js';
import type { OutboxWriter } from '../../../platform/outbox/index.js';
import { ActivateMesocycleUseCase } from '../application/activate-mesocycle.use-case.js';
import { CreateMesocycleUseCase } from '../application/create-mesocycle.use-case.js';
import { StudentWorkoutsQuery } from '../application/student-workouts.query.js';
import { input, loneStudent, prescriptionWorld, student, trainer } from './use-case-setup.js';

function setup() {
  const world = prescriptionWorld();
  const { uow, mesocycles, access, views, clock, ids } = world;
  const outbox = { append: () => Promise.resolve('ev') } as unknown as OutboxWriter;
  return {
    create: new CreateMesocycleUseCase(uow, mesocycles, access, views, clock, ids),
    activate: new ActivateMesocycleUseCase(
      uow,
      mesocycles,
      access,
      views,
      outbox,
      { timezoneOf: () => Promise.resolve('America/Sao_Paulo') },
      clock,
    ),
    workouts: new StudentWorkoutsQuery(uow, mesocycles, views),
  };
}

async function withActive() {
  const ctx = setup();
  const active = await ctx.activate.execute(
    trainer,
    (await ctx.create.execute(trainer, { ...input(), studentId: student.id })).id,
  );
  return { ...ctx, active };
}

describe('treino do aluno', () => {
  it('sem ficha ativa: null e lista vazia, não erro', async () => {
    const { create, workouts } = setup();
    await create.execute(trainer, { ...input(), studentId: student.id });

    expect(await workouts.active(student)).toBeNull();
    expect(await workouts.list(student)).toEqual([]);
  });

  it('lista as sessões da ficha ativa com tempo estimado e busca sem acento', async () => {
    const { workouts, active } = await withActive();

    expect(await workouts.list(student)).toEqual([
      expect.objectContaining({ name: 'Treino A', order: 1, exerciseCount: 2 }),
      expect.objectContaining({ name: 'Treino B', order: 2, exerciseCount: 1 }),
    ]);
    expect((await workouts.list(student, 'treino b')).map((w) => w.name)).toEqual(['Treino B']);
    expect((await workouts.active(student))?.id).toBe(active.id);
  });

  it('prévia da sessão traz os exercícios; sessão de outro aluno é 404', async () => {
    const { workouts, active } = await withActive();
    const sessionId = active.sessions[0]!.prescribedSessionId;

    const workout = await workouts.detail(student, sessionId);
    expect(workout).toMatchObject({
      mesocycleId: active.id,
      name: 'Treino A',
      items: [
        expect.objectContaining({ exercise: expect.objectContaining({ name: 'Supino reto' }) }),
        expect.objectContaining({ order: 2 }),
      ],
    });
    expect(workout.estimatedMinutes).toBeGreaterThan(0);
    await expect(workouts.detail(loneStudent, sessionId)).rejects.toBeInstanceOf(NotFoundError);
    expect(await workouts.list(loneStudent)).toEqual([]);
  });
});
