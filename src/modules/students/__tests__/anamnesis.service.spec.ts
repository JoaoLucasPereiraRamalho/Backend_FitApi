import { FixedClock, SequentialIdGenerator } from '../../../platform/clock-and-ids/index.js';
import type { TransactionContext, UnitOfWork } from '../../../platform/database/index.js';
import type { AuthenticatedUser } from '../../../shared-kernel/auth/index.js';
import type { HealthDataConsents, IdentityQueries } from '../../identity/index.js';
import { AnamnesisService } from '../anamnesis.service.js';
import { anamnesisContentSchema, saveAnamnesisSchema } from '../schemas/anamnesis.schema.js';
import { InMemoryStudents } from './in-memory-students.js';

const NOW = new Date('2026-11-21T12:00:00Z');
const student: AuthenticatedUser = {
  id: '00000000-0000-7000-8000-00000000000c',
  role: 'STUDENT',
  sessionId: 's1',
};

function setup() {
  const db = new InMemoryStudents();
  const consented = new Set<string>();
  const uow = {
    run: <T>(work: (tx: TransactionContext) => Promise<T>) => work({} as TransactionContext),
  } as unknown as UnitOfWork;
  const consents = {
    hasActive: (_tx: TransactionContext, userId: string) => Promise.resolve(consented.has(userId)),
    grant: vi.fn((_tx: TransactionContext, input: { userId: string }) => {
      consented.add(input.userId);
      return Promise.resolve();
    }),
  };
  const identity = {
    getUserSummaries: (ids: string[]) =>
      Promise.resolve(new Map(ids.map((id) => [id, { id, name: 'Ana Souza', role: 'STUDENT' }]))),
  } as unknown as IdentityQueries;
  const service = new AnamnesisService(
    uow,
    db.anamnesisRepository,
    consents as unknown as HealthDataConsents,
    identity,
    new FixedClock(NOW),
    new SequentialIdGenerator(
      Array.from(
        { length: 20 },
        (_, i) => `00000000-0000-7000-8000-${String(i).padStart(12, '0')}`,
      ),
    ),
  );
  return { db, service, consents, consented };
}

const input = (overrides: Record<string, unknown> = {}) =>
  saveAnamnesisSchema.parse({
    objective: { goal: 'Hipertrofia', desiredFrequencyPerWeek: 5 },
    health: {
      conditions: ['Hipertensão leve'],
      medications: ['Losartana'],
      currentPains: [{ area: 'Ombro direito', description: 'Dor leve ao supino', severity: 3 }],
    },
    ...overrides,
  });

describe('AnamnesisService', () => {
  it('sem anamnese, a atual é null', async () => {
    const { service } = setup();
    await expect(service.current(student.id)).resolves.toBeNull();
  });

  it('a primeira gravação exige o aceite de dados de saúde e registra o consentimento', async () => {
    const { service, consents, db } = setup();

    await expect(service.save(student, input())).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      details: [expect.objectContaining({ field: 'acceptedHealthDataTerms' })],
    });
    expect(db.anamneses).toEqual([]);

    await service.save(student, input({ acceptedHealthDataTerms: true }));
    expect(consents.grant).toHaveBeenCalledTimes(1);
  });

  it('cada salvamento cria uma versão nova e a anterior fica no histórico', async () => {
    const { service, db } = setup();
    const first = await service.save(student, input({ acceptedHealthDataTerms: true }));
    const second = await service.save(
      student,
      input({ objective: { goal: 'Emagrecimento', desiredFrequencyPerWeek: 4 } }),
    );

    expect(first).toMatchObject({ version: 1, updatedAt: NOW.toISOString() });
    expect(second).toMatchObject({ version: 2, objective: { goal: 'Emagrecimento' } });
    expect(db.anamneses[0]?.versions.map((version) => version.number)).toEqual([1, 2]);
    await expect(service.current(student.id)).resolves.toMatchObject({
      version: 2,
      updatedBy: { id: student.id, name: 'Ana Souza', role: 'STUDENT' },
      painAlerts: ['Ombro direito: Dor leve ao supino'],
      health: { medications: ['Losartana'], injuries: [] },
    });
  });
});

describe('schema da anamnese', () => {
  it('aceita salvar aos poucos e preenche o que falta com vazio', () => {
    expect(anamnesisContentSchema.parse({})).toMatchObject({
      objective: { goal: null },
      health: { conditions: [], currentPains: [] },
      previousTraining: null,
    });
  });

  it('recusa intensidade de dor fora de 0 a 10 e frequência acima de 7', () => {
    const result = anamnesisContentSchema.safeParse({
      objective: { desiredFrequencyPerWeek: 8 },
      health: { currentPains: [{ area: 'Joelho', severity: 11 }] },
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((issue) => issue.path.join('.'))).toEqual([
      'objective.desiredFrequencyPerWeek',
      'health.currentPains.0.severity',
    ]);
  });
});
