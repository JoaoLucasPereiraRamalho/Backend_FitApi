import { Mesocycle, planActivation } from '../domain/mesocycle.js';
import { content, day, session } from './fixtures.js';

const NOW = new Date('2026-11-21T12:00:00Z');
const LATER = new Date('2026-12-01T12:00:00Z');
const TODAY = day('2026-11-21');

const draft = (overrides: Parameters<typeof content>[1] = {}, sessions = content().sessions) =>
  Mesocycle.draft({
    id: 'm1',
    ownerId: 't1',
    studentId: 's1',
    content: content(sessions, overrides),
    now: NOW,
  });

describe('máquina de estados do mesociclo', () => {
  it('DRAFT → ACTIVE: grava ativação e usa hoje como início quando não há data', () => {
    const mesocycle = draft({ startsOn: null, endsOn: null });

    expect(mesocycle.activate(NOW, TODAY)).toBe(true);
    expect(mesocycle.snapshot).toMatchObject({
      status: 'ACTIVE',
      activatedAt: NOW,
      startsOn: TODAY,
    });
  });

  it('ativar mantém a data de início escolhida pelo treinador', () => {
    const mesocycle = draft();
    mesocycle.activate(NOW, TODAY);
    expect(mesocycle.snapshot.startsOn).toBe('2026-11-23');
  });

  it('ativar de novo uma ficha ativa é idempotente', () => {
    const mesocycle = draft();
    mesocycle.activate(NOW, TODAY);

    expect(mesocycle.activate(LATER, TODAY)).toBe(false);
    expect(mesocycle.snapshot.activatedAt).toEqual(NOW);
  });

  it('ativar exige ficha completa (sessão sem exercício é 422)', () => {
    const mesocycle = draft({}, [session('Treino A', [])]);

    expect(() => mesocycle.activate(NOW, TODAY)).toThrow(
      expect.objectContaining({ code: 'VALIDATION_ERROR' }) as Error,
    );
    expect(mesocycle.status).toBe('DRAFT');
  });

  it('ACTIVE → ARCHIVED; arquivar de novo é idempotente', () => {
    const mesocycle = draft();
    mesocycle.activate(NOW, TODAY);

    expect(mesocycle.archive(LATER)).toBe(true);
    expect(mesocycle.snapshot).toMatchObject({ status: 'ARCHIVED', archivedAt: LATER });
    expect(mesocycle.archive(LATER)).toBe(false);
  });

  it('DRAFT que nunca ativou não vai direto a ARCHIVED', () => {
    expect(() => draft().archive(NOW)).toThrow(
      expect.objectContaining({ code: 'MESOCYCLE_INVALID_TRANSITION' }) as Error,
    );
  });

  it('ARCHIVED não volta a ACTIVE', () => {
    const mesocycle = draft();
    mesocycle.activate(NOW, TODAY);
    mesocycle.archive(LATER);

    expect(() => mesocycle.activate(LATER, TODAY)).toThrow(
      expect.objectContaining({ code: 'MESOCYCLE_INVALID_TRANSITION' }) as Error,
    );
  });

  it('só DRAFT é editado (ativo nunca volta a rascunho) e só DRAFT é excluído', () => {
    const editable = draft();
    editable.edit(content(undefined, { name: 'Força' }), LATER);
    expect(editable.snapshot).toMatchObject({ name: 'Força', updatedAt: LATER });
    expect(() => editable.assertDeletable()).not.toThrow();

    editable.activate(LATER, TODAY);
    expect(() => editable.edit(content(), LATER)).toThrow(
      expect.objectContaining({ code: 'MESOCYCLE_NOT_EDITABLE' }) as Error,
    );
    expect(() => editable.assertDeletable()).toThrow(
      expect.objectContaining({ code: 'MESOCYCLE_INVALID_TRANSITION' }) as Error,
    );
  });

  it('editar rascunho valida a estrutura de novo', () => {
    expect(() => draft().edit(content(undefined, { name: '' }), LATER)).toThrow(
      expect.objectContaining({ code: 'VALIDATION_ERROR' }) as Error,
    );
  });

  it('um ativo por aluno: ativar outra ficha arquiva a atual; reativar a mesma não arquiva nada', () => {
    const current = draft();
    current.activate(NOW, TODAY);
    const next = Mesocycle.draft({
      id: 'm2',
      ownerId: 't1',
      studentId: 's1',
      content: content(),
      now: LATER,
    });

    expect(planActivation(next, current).toArchive).toBe(current);
    expect(planActivation(current, current).toArchive).toBeNull();
    expect(planActivation(next, null).toArchive).toBeNull();
  });
});

describe('versão otimista do rascunho', () => {
  it('cada edição sobe a versão; editar sobre versão antiga é 409', () => {
    const mesocycle = draft();
    expect(mesocycle.snapshot.version).toBe(1);

    mesocycle.edit(content(undefined, { name: 'Aba 1' }), LATER, 1);
    expect(mesocycle.snapshot.version).toBe(2);
    expect(() => mesocycle.edit(content(undefined, { name: 'Aba 2' }), LATER, 1)).toThrow(
      expect.objectContaining({ code: 'VERSION_CONFLICT' }) as Error,
    );
    expect(mesocycle.snapshot.name).toBe('Aba 1');
  });
});
