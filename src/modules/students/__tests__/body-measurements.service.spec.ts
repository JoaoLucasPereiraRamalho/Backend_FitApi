import { FixedClock, SequentialIdGenerator } from '../../../platform/clock-and-ids/index.js';
import type { TransactionContext, UnitOfWork } from '../../../platform/database/index.js';
import type { AuthenticatedUser } from '../../../shared-kernel/auth/index.js';
import { NotFoundError } from '../../../shared-kernel/errors/index.js';
import type { LinkingQueries } from '../../linking/index.js';
import { BodyMeasurementsService } from '../body-measurements.service.js';
import { HealthDataAudit } from '../health-data-audit.js';
import { InMemoryStudents } from './in-memory-students.js';

const NOW = new Date('2026-11-21T12:00:00Z');
const student: AuthenticatedUser = {
  id: '00000000-0000-7000-8000-00000000000c',
  role: 'STUDENT',
  sessionId: 's1',
};
const otherStudent: AuthenticatedUser = { ...student, id: '00000000-0000-7000-8000-00000000000d' };
const trainer: AuthenticatedUser = {
  ...student,
  id: '00000000-0000-7000-8000-00000000000a',
  role: 'TRAINER',
};

function setup() {
  const db = new InMemoryStudents();
  const links = new Set<string>();
  const uow = {
    run: <T>(work: (tx: TransactionContext) => Promise<T>) => work({} as TransactionContext),
  } as unknown as UnitOfWork;
  const ids = (prefix: string) =>
    new SequentialIdGenerator(
      Array.from(
        { length: 30 },
        (_, i) => `00000000-0000-7000-${prefix}-${String(i).padStart(12, '0')}`,
      ),
    );
  const linking = {
    assertTrainerOwnsStudent: (trainerId: string, studentId: string) =>
      links.has(`${trainerId}:${studentId}`)
        ? Promise.resolve()
        : Promise.reject(new NotFoundError()),
  } as unknown as LinkingQueries;
  const service = new BodyMeasurementsService(
    uow,
    db.bodyMeasurementsRepository,
    linking,
    new HealthDataAudit(db.healthDataAccessRepository, new FixedClock(NOW), ids('9000')),
    new FixedClock(NOW),
    ids('8000'),
  );
  return { db, service, links };
}

const day = (n: number) => `2026-11-${String(n).padStart(2, '0')}T08:00:00Z`;

describe('BodyMeasurementsService', () => {
  it('registra peso e medidas opcionais e devolve números', async () => {
    const { service } = setup();

    await expect(
      service.create(student, {
        measuredAt: day(20),
        weightKg: 82.4,
        bodyFatPercent: 14.5,
        waistCm: 84,
      }),
    ).resolves.toEqual({
      id: expect.any(String) as string,
      measuredAt: '2026-11-20T08:00:00.000Z',
      weightKg: 82.4,
      bodyFatPercent: 14.5,
      waistCm: 84,
      armCm: null,
      thighCm: null,
    });
  });

  it('recusa medida no futuro (422)', async () => {
    const { service } = setup();

    await expect(
      service.create(student, { measuredAt: '2026-11-22T08:00:00Z', weightKg: 80 }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  });

  it('lista por período, mais recentes primeiro, só do próprio aluno', async () => {
    const { service } = setup();
    for (const n of [1, 10, 20])
      await service.create(student, { measuredAt: day(n), weightKg: 80 + n });
    await service.create(otherStudent, { measuredAt: day(15), weightKg: 60 });

    const all = await service.listMine(student, { limit: 20 });
    const period = await service.listMine(student, { limit: 20, from: day(5), to: day(20) });

    expect(all.data.map((row) => row.weightKg)).toEqual([100, 90, 81]);
    expect(period.data.map((row) => row.weightKg)).toEqual([100, 90]);
  });

  it('apaga só a própria medida; a de outro aluno é 404', async () => {
    const { service, db } = setup();
    const mine = await service.create(student, { measuredAt: day(1), weightKg: 80 });

    await expect(service.remove(otherStudent, mine.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await service.remove(student, mine.id);
    expect(db.measurements).toEqual([]);
  });

  it('treinador vinculado lê com auditoria; sem vínculo é 404', async () => {
    const { service, db, links } = setup();
    await service.create(student, { measuredAt: day(1), weightKg: 80 });

    await expect(service.listForTrainer(trainer, student.id, { limit: 20 })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    links.add(`${trainer.id}:${student.id}`);
    await expect(service.listForTrainer(trainer, student.id, { limit: 20 })).resolves.toMatchObject(
      {
        data: [expect.objectContaining({ weightKg: 80 })],
      },
    );
    expect(db.accesses).toEqual([
      expect.objectContaining({ readerId: trainer.id, resource: 'BODY_MEASUREMENTS' }),
    ]);
  });
});
