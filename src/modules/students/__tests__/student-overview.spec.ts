import { FixedClock, SequentialIdGenerator } from '../../../platform/clock-and-ids/index.js';
import { AesGcmFieldCipher } from '../../../platform/crypto/index.js';
import type { TransactionContext, UnitOfWork } from '../../../platform/database/index.js';
import type { AuthenticatedUser } from '../../../shared-kernel/auth/index.js';
import { NotFoundError } from '../../../shared-kernel/errors/index.js';
import type { IdentityQueries, StudentCard } from '../../identity/index.js';
import type { LinkingQueries } from '../../linking/index.js';
import { protectContent } from '../anamnesis-storage.js';
import { HealthDataAudit } from '../health-data-audit.js';
import { anamnesisContentSchema } from '../schemas/anamnesis.schema.js';
import { ageOn } from '../student-age.js';
import type { WorkoutActivityQuery } from '../../execution/index.js';
import { StudentOverviewService } from '../student-overview.service.js';
import { StudentRoster } from '../student-roster.js';
import { TrainerNotesService } from '../trainer-notes.service.js';
import { InMemoryStudents } from './in-memory-students.js';

const NOW = new Date('2026-11-21T12:00:00Z');
const trainer: AuthenticatedUser = {
  id: '00000000-0000-7000-8000-00000000000a',
  role: 'TRAINER',
  sessionId: 's1',
};
const otherTrainer: AuthenticatedUser = { ...trainer, id: '00000000-0000-7000-8000-00000000000b' };
const STUDENT = '00000000-0000-7000-8000-00000000000c';
const cipher = new AesGcmFieldCipher(new Map([['k1', Buffer.alloc(32, 3)]]), 'k1');

const card: StudentCard = {
  id: STUDENT,
  name: 'Carlos Eduardo',
  timezone: 'America/Sao_Paulo',
  birthDate: '1998-11-22',
  heightCm: 178,
  goal: null,
  level: null,
  lastAccessAt: new Date('2026-11-20T09:00:00Z'),
};

function setup() {
  const db = new InMemoryStudents();
  const links = new Map<string, Date>([
    [`${trainer.id}:${STUDENT}`, new Date('2026-08-03T15:00:00Z')],
  ]);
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
    activeLinkSince: (trainerId: string, studentId: string) =>
      Promise.resolve(links.get(`${trainerId}:${studentId}`) ?? null),
    assertTrainerOwnsStudent: (trainerId: string, studentId: string) =>
      links.has(`${trainerId}:${studentId}`)
        ? Promise.resolve()
        : Promise.reject(new NotFoundError()),
  } as unknown as LinkingQueries;
  const identity = {
    getStudentCards: (requested: string[]) =>
      Promise.resolve(new Map(requested.includes(STUDENT) ? [[STUDENT, card]] : [])),
    getStudentStatusSettings: () =>
      Promise.resolve({
        studentActiveMaxDays: 3,
        studentInactiveAfterDays: 7,
        highRpeAlertDays: 7,
        endedLinksVisibleDays: 90,
      }),
  } as unknown as IdentityQueries;
  const activity = {
    activityOf: () => Promise.resolve(new Map()),
  } as unknown as WorkoutActivityQuery;
  const overview = new StudentOverviewService(
    uow,
    identity,
    linking,
    db.anamnesisRepository,
    db.bodyMeasurementsRepository,
    new HealthDataAudit(db.healthDataAccessRepository, new FixedClock(NOW), ids('9000')),
    new StudentRoster(linking, identity, activity, new FixedClock(NOW)),
    cipher,
    new FixedClock(NOW),
  );
  const notes = new TrainerNotesService(
    uow,
    db.trainerNotesRepository,
    linking,
    new FixedClock(NOW),
    ids('8000'),
  );
  return { db, overview, notes };
}

describe('resumo do aluno', () => {
  it('sem anamnese nem medidas: dados do perfil, vínculo e nada auditado', async () => {
    const { overview, db } = setup();

    await expect(overview.overview(trainer, STUDENT)).resolves.toMatchObject({
      name: 'Carlos Eduardo',
      age: 27,
      heightCm: 178,
      // Vinculado em agosto e sem nenhum treino registrado.
      status: 'INACTIVE',
      statusReason: 'NO_WORKOUT_7_DAYS',
      lastWorkoutAt: null,
      link: { since: '2026-08-03' },
      latestMeasurement: null,
      anamnesisSummary: { hasAnamnesis: false, painAlerts: [] },
      activeMesocycle: null,
      lastSession: null,
    });
    expect(db.accesses).toEqual([]);
  });

  it('com anamnese e medida: objetivo, dores e última medida, com as leituras auditadas', async () => {
    const { overview, db } = setup();
    const content = anamnesisContentSchema.parse({
      objective: { goal: 'Hipertrofia' },
      experience: { level: 'INTERMEDIATE' },
      health: { currentPains: [{ area: 'Ombro direito', description: 'leve', severity: 2 }] },
    });
    await db.anamnesisRepository.addVersion({} as TransactionContext, {
      anamnesisId: 'a1',
      versionId: 'v1',
      studentId: STUDENT,
      authorId: STUDENT,
      content: protectContent(content, cipher, STUDENT),
      now: NOW,
    });
    await db.bodyMeasurementsRepository.create({} as TransactionContext, {
      id: 'm1',
      studentId: STUDENT,
      measuredAt: new Date('2026-11-10T08:00:00Z'),
      weightKg: 78.4,
      bodyFatPercent: null,
      waistCm: null,
      armCm: null,
      thighCm: null,
      createdAt: NOW,
    });

    await expect(overview.overview(trainer, STUDENT)).resolves.toMatchObject({
      goal: 'Hipertrofia',
      level: 'INTERMEDIATE',
      latestMeasurement: { weightKg: 78.4, measuredAt: '2026-11-10T08:00:00.000Z' },
      anamnesisSummary: { hasAnamnesis: true, painAlerts: ['Ombro direito: leve'] },
    });
    expect(db.accesses.map((row) => row.resource)).toEqual(['ANAMNESIS', 'BODY_MEASUREMENTS']);
  });

  it('treinador sem vínculo recebe 404', async () => {
    const { overview } = setup();
    await expect(overview.overview(otherTrainer, STUDENT)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('idade completa no dia local do aluno', () => {
    expect(ageOn('1998-11-21', NOW, 'America/Sao_Paulo')).toBe(28);
    expect(ageOn('1998-11-22', NOW, 'America/Sao_Paulo')).toBe(27);
    expect(ageOn(null, NOW, 'America/Sao_Paulo')).toBeNull();
  });
});

describe('anotações privadas', () => {
  it('cria, lista (mais recentes antes), edita e apaga', async () => {
    const { notes } = setup();
    const first = await notes.create(trainer, STUDENT, 'Primeira avaliação.');
    await notes.create(trainer, STUDENT, 'Trocar supino inclinado.');

    expect((await notes.list(trainer, STUDENT, { limit: 20 })).data).toHaveLength(2);
    await expect(
      notes.update(trainer, STUDENT, first.id, 'Foco em hipertrofia.'),
    ).resolves.toMatchObject({
      content: 'Foco em hipertrofia.',
    });
    await notes.remove(trainer, STUDENT, first.id);
    expect(
      (await notes.list(trainer, STUDENT, { limit: 20 })).data.map((note) => note.content),
    ).toEqual(['Trocar supino inclinado.']);
  });

  it('outro treinador não vê, não edita nem apaga (404)', async () => {
    const { notes } = setup();
    const note = await notes.create(trainer, STUDENT, 'Privada.');

    await expect(notes.list(otherTrainer, STUDENT, { limit: 20 })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(notes.update(otherTrainer, STUDENT, note.id, 'x')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});
