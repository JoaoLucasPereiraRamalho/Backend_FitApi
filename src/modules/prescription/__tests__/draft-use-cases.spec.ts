import { CreateMesocycleUseCase } from '../application/create-mesocycle.use-case.js';
import { DeleteMesocycleUseCase } from '../application/delete-mesocycle.use-case.js';
import { GetMesocycleQuery } from '../application/get-mesocycle.query.js';
import { ListMesocyclesQuery } from '../application/list-mesocycles.query.js';
import { UpdateMesocycleUseCase } from '../application/update-mesocycle.use-case.js';
import { day } from './fixtures.js';
import {
  ARCHIVED_EXERCISE,
  BASE_EXERCISE,
  FOREIGN_EXERCISE,
  input,
  loneStudent,
  NOW,
  otherTrainer,
  prescriptionWorld,
  student,
  trainer,
} from './use-case-setup.js';

function setup() {
  const world = prescriptionWorld();
  const { uow, mesocycles, access, views, clock, ids, linking } = world;
  return {
    ...world,
    create: new CreateMesocycleUseCase(uow, mesocycles, access, views, clock, ids),
    update: new UpdateMesocycleUseCase(uow, mesocycles, access, views, clock, ids),
    remove: new DeleteMesocycleUseCase(uow, mesocycles, access),
    get: new GetMesocycleQuery(uow, mesocycles, access, views),
    list: new ListMesocyclesQuery(uow, mesocycles, linking, views),
  };
}

describe('rascunho da ficha', () => {
  it('treinador cria para o aluno dele, com resumo dos exercícios e tempo estimado', async () => {
    const { create } = setup();

    const view = await create.execute(trainer, { ...input(), studentId: student.id });

    expect(view).toMatchObject({
      status: 'DRAFT',
      version: 1,
      ownerId: trainer.id,
      studentId: student.id,
      startsOn: '2026-11-23',
    });
    expect(view.sessions.map((s) => [s.name, s.order, s.items.length])).toEqual([
      ['Treino A', 1, 2],
      ['Treino B', 1 + 1, 1],
    ]);
    expect(view.sessions[0]?.items[0]?.exercise).toMatchObject({ name: 'Supino reto' });
    expect(view.sessions[0]?.estimatedMinutes).toBeGreaterThan(0);
  });

  it('aluno de outro treinador é 404; treinador precisa informar o aluno (422)', async () => {
    const { create } = setup();

    await expect(
      create.execute(otherTrainer, { ...input(), studentId: student.id }),
    ).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(create.execute(trainer, input())).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
    });
  });

  it('aluno autônomo cria para si; aluno com treinador não (403)', async () => {
    const { create } = setup();

    await expect(
      create.execute(loneStudent, input([{ name: 'A', exerciseIds: [BASE_EXERCISE] }])),
    ).resolves.toMatchObject({
      ownerId: loneStudent.id,
      studentId: loneStudent.id,
    });
    await expect(create.execute(student, input())).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('exercício de outro dono ou arquivado é 422 no item', async () => {
    const { create } = setup();

    await expect(
      create.execute(trainer, {
        ...input([
          { name: 'A', exerciseIds: [BASE_EXERCISE, FOREIGN_EXERCISE, ARCHIVED_EXERCISE] },
        ]),
        studentId: student.id,
      }),
    ).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      details: [
        expect.objectContaining({ field: 'sessions[0].items[1].exerciseId' }),
        expect.objectContaining({ field: 'sessions[0].items[2].exerciseId' }),
      ],
    });
  });

  it('PUT troca a árvore inteira e sobe a versão; versão antiga é 409', async () => {
    const { create, update, mesocycles } = setup();
    const created = await create.execute(trainer, { ...input(), studentId: student.id });

    const saved = await update.execute(trainer, created.id, {
      ...input([{ name: 'Full body', exerciseIds: [BASE_EXERCISE] }], 'Força'),
      version: 1,
    });

    expect(saved).toMatchObject({ name: 'Força', version: 2 });
    expect(saved.sessions.map((s) => s.name)).toEqual(['Full body']);
    await expect(
      update.execute(trainer, created.id, { ...input(), version: 1 }),
    ).rejects.toMatchObject({
      code: 'VERSION_CONFLICT',
    });
    expect(mesocycles.rows.get(created.id)?.name).toBe('Força');
  });

  it('ficha ativa não é editada (409) nem excluída (409)', async () => {
    const { create, update, remove, mesocycles } = setup();
    const created = await create.execute(trainer, { ...input(), studentId: student.id });
    const row = mesocycles.rows.get(created.id)!;
    mesocycles.rows.set(created.id, {
      ...row,
      status: 'ACTIVE',
      activatedAt: NOW,
      startsOn: day('2026-11-23'),
    });

    await expect(
      update.execute(trainer, created.id, { ...input(), version: 1 }),
    ).rejects.toMatchObject({
      code: 'MESOCYCLE_NOT_EDITABLE',
    });
    await expect(remove.execute(trainer, created.id)).rejects.toMatchObject({
      code: 'MESOCYCLE_INVALID_TRANSITION',
    });
  });

  it('exclui rascunho; outro treinador recebe 404 em tudo', async () => {
    const { create, update, remove, get, mesocycles } = setup();
    const created = await create.execute(trainer, { ...input(), studentId: student.id });

    await expect(get.execute(otherTrainer, created.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(
      update.execute(otherTrainer, created.id, { ...input(), version: 1 }),
    ).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(remove.execute(otherTrainer, created.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await remove.execute(trainer, created.id);
    expect(mesocycles.rows.has(created.id)).toBe(false);
  });

  it('o aluno lê a ficha dele; a lista do treinador traz as fichas do aluno', async () => {
    const { create, get, list } = setup();
    const created = await create.execute(trainer, { ...input(), studentId: student.id });

    await expect(get.execute(student, created.id)).resolves.toMatchObject({ id: created.id });
    await expect(list.execute(trainer, { studentId: student.id })).resolves.toEqual([
      expect.objectContaining({ id: created.id, sessionCount: 2, itemCount: 3 }),
    ]);
    await expect(list.execute(otherTrainer, { studentId: student.id })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});
