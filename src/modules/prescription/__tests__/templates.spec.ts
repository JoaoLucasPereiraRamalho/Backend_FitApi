import { NotFoundError } from '../../../shared-kernel/errors/index.js';
import { CreateMesocycleUseCase } from '../application/create-mesocycle.use-case.js';
import { CreateTemplateUseCase } from '../application/create-template.use-case.js';
import { DeleteTemplateUseCase } from '../application/delete-template.use-case.js';
import { InstantiateTemplateUseCase } from '../application/instantiate-template.use-case.js';
import { TemplateViews } from '../application/template-view.js';
import { TemplateQueries } from '../application/template.queries.js';
import { UpdateMesocycleUseCase } from '../application/update-mesocycle.use-case.js';
import { InMemoryTemplates } from './in-memory-templates.js';
import {
  BASE_EXERCISE,
  input,
  OWN_EXERCISE,
  otherTrainer,
  prescriptionWorld,
  student,
  trainer,
} from './use-case-setup.js';

const SECOND_STUDENT = '00000000-0000-7000-8000-000000000005';

function setup() {
  const world = prescriptionWorld();
  world.links.set(SECOND_STUDENT, trainer.id);
  const { uow, mesocycles, access, views, clock, ids, exercises } = world;
  const templates = new InMemoryTemplates();
  const templateViews = new TemplateViews(exercises);
  return {
    ...world,
    templates,
    createMesocycle: new CreateMesocycleUseCase(uow, mesocycles, access, views, clock, ids),
    updateMesocycle: new UpdateMesocycleUseCase(uow, mesocycles, access, views, clock, ids),
    create: new CreateTemplateUseCase(
      uow,
      mesocycles,
      templates,
      access,
      templateViews,
      clock,
      ids,
    ),
    queries: new TemplateQueries(uow, templates, templateViews),
    remove: new DeleteTemplateUseCase(uow, templates),
    instantiate: new InstantiateTemplateUseCase(
      uow,
      templates,
      mesocycles,
      access,
      exercises,
      views,
      clock,
      ids,
    ),
  };
}

async function withTemplate() {
  const ctx = setup();
  const source = await ctx.createMesocycle.execute(trainer, { ...input(), studentId: student.id });
  const template = await ctx.create.execute(trainer, {
    name: '  ABC iniciante ',
    description: 'Base para quem está começando',
    fromMesocycleId: source.id,
  });
  return { ...ctx, source, template };
}

describe('templates', () => {
  it('salva a estrutura da ficha sem dados do aluno', async () => {
    const { template, templates } = await withTemplate();

    expect(template).toMatchObject({
      name: 'ABC iniciante',
      focus: 'Hipertrofia',
      weeks: 8,
      sessionCount: 2,
      itemCount: 3,
    });
    expect(template.sessions[0]!.items[0]).toMatchObject({
      exerciseId: BASE_EXERCISE,
      exercise: { name: 'Supino reto' },
      sets: 4,
    });
    const stored = JSON.stringify([...templates.rows.values()][0]);
    expect(stored).not.toContain(student.id);
    expect(stored).not.toContain('2026-11-23');
  });

  it('instancia um rascunho independente para outro aluno, sem datas', async () => {
    const { template, instantiate, updateMesocycle, queries } = await withTemplate();

    const draft = await instantiate.execute(trainer, template.id, { studentId: SECOND_STUDENT });

    expect(draft).toMatchObject({
      status: 'DRAFT',
      studentId: SECOND_STUDENT,
      ownerId: trainer.id,
      clonedFromId: null,
      name: 'ABC iniciante',
      startsOn: null,
      endsOn: null,
      removedItems: [],
    });
    expect(draft.sessions.map((s) => s.items.length)).toEqual([2, 1]);

    await updateMesocycle.execute(trainer, draft.id, {
      ...input([{ name: 'Só A', exerciseIds: [BASE_EXERCISE] }]),
      version: 1,
    });
    const unchanged = await queries.detail(trainer, template.id);
    expect(unchanged.sessions.map((s) => s.name)).toEqual(['Treino A', 'Treino B']);
  });

  it('exercício arquivado depois de salvar o template fica de fora e é informado', async () => {
    const { template, instantiate, exercises } = await withTemplate();
    const cards = await exercises.cards([OWN_EXERCISE]);
    const own = cards.get(OWN_EXERCISE)!;
    vi.spyOn(exercises, 'cards').mockImplementation((ids) =>
      Promise.resolve(
        new Map(
          ids.map((id) => [
            id,
            id === OWN_EXERCISE
              ? { ...own, archived: true }
              : { ...own, id, name: 'Supino reto', ownerId: null },
          ]),
        ),
      ),
    );

    const draft = await instantiate.execute(trainer, template.id, {
      studentId: student.id,
      name: 'ABC da Ana',
    });

    expect(draft.name).toBe('ABC da Ana');
    expect(draft.removedItems).toEqual([
      { sessionName: 'Treino A', exerciseId: OWN_EXERCISE, exerciseName: 'Remada no TRX' },
    ]);
  });

  it('template e ficha de outro treinador são 404', async () => {
    const { template, source, create, queries, remove, instantiate } = await withTemplate();

    await expect(queries.detail(otherTrainer, template.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(remove.execute(otherTrainer, template.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      instantiate.execute(otherTrainer, template.id, { studentId: student.id }),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      create.execute(otherTrainer, { name: 'X', description: null, fromMesocycleId: source.id }),
    ).rejects.toBeInstanceOf(NotFoundError);
    expect(await queries.list(otherTrainer)).toEqual([]);
  });

  it('instanciar para aluno que não é do treinador é 404', async () => {
    const { template, instantiate } = await withTemplate();
    await expect(
      instantiate.execute(trainer, template.id, {
        studentId: '00000000-0000-7000-8000-000000000099',
      }),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it('nome vazio é 422 e excluir tira da lista', async () => {
    const { source, create, queries, remove, template } = await withTemplate();
    await expect(
      create.execute(trainer, { name: ' ', description: null, fromMesocycleId: source.id }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });

    await remove.execute(trainer, template.id);
    expect(await queries.list(trainer)).toEqual([]);
  });
});
