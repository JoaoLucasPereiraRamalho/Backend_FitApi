import { FixedClock, SequentialIdGenerator } from '../../../platform/clock-and-ids/index.js';
import type { UnitOfWork } from '../../../platform/database/index.js';
import { DomainError } from '../../../shared-kernel/errors/index.js';
import { EmailAlreadyExistsError } from '../identity.errors.js';
import {
  IdentityService,
  type CreateUserInput,
  type RegisterTrainerCommand,
} from '../identity.service.js';
import { PasswordHasher } from '../password-hasher.js';
import { MissingSystemSettingError } from '../system-settings.repository.js';
import { InMemoryIdentity } from './in-memory-identity.js';

const NOW = '2026-11-20T12:00:00Z';

function setup() {
  const db = new InMemoryIdentity();
  const hasher = new PasswordHasher();
  const service = new IdentityService(
    db.uow as unknown as UnitOfWork,
    db.usersRepository,
    db.trainerProfilesRepository,
    db.consentsRepository,
    db.settingsRepository,
    hasher,
    new FixedClock(NOW),
    new SequentialIdGenerator(['id-1', 'id-2', 'id-3', 'id-4', 'id-5', 'id-6']),
  );
  return { service, db, hasher };
}

const trainer: CreateUserInput = {
  name: '  João Silva ',
  email: '  Joao.Silva@Exemplo.com ',
  password: 'Senha1234',
  role: 'TRAINER',
  timezone: 'America/Sao_Paulo',
};

describe('IdentityService.createUser', () => {
  it('guarda só o hash Argon2id da senha, com e-mail normalizado', async () => {
    const { service, db, hasher } = setup();

    const created = await service.createUser(trainer);

    const [row] = db.users;
    expect(row?.passwordHash).toMatch(/^\$argon2id\$/);
    expect(row?.passwordHash).not.toContain('Senha1234');
    await expect(hasher.verify('Senha1234', row?.passwordHash ?? '')).resolves.toBe(true);
    expect(created).toEqual({
      id: 'id-1',
      name: 'João Silva',
      email: 'joao.silva@exemplo.com',
      role: 'TRAINER',
      timezone: 'America/Sao_Paulo',
      loadUnit: 'KG',
      emailVerified: false,
      createdAt: new Date(NOW),
    });
    expect(created).not.toHaveProperty('passwordHash');
  });

  it('recusa e-mail que já tem conta, mesmo com outra caixa, com 409 EMAIL_ALREADY_EXISTS', async () => {
    const { service, db } = setup();
    await service.createUser(trainer);

    const duplicate = service.createUser({ ...trainer, email: 'JOAO.SILVA@exemplo.COM' });

    await expect(duplicate).rejects.toBeInstanceOf(EmailAlreadyExistsError);
    await expect(duplicate).rejects.toMatchObject({
      code: 'EMAIL_ALREADY_EXISTS',
      httpStatus: 409,
    });
    expect(db.users).toHaveLength(1);
  });

  it('recusa senha fora da política com 422 no campo password, sem abrir transação', async () => {
    const { service, db } = setup();

    const weak = service.createUser({ ...trainer, password: 'curta1' });

    await expect(weak).rejects.toBeInstanceOf(DomainError);
    await expect(weak).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      details: [{ field: 'password', rule: 'min_length', message: expect.any(String) }],
    });
    expect(db.uow.run).not.toHaveBeenCalled();
    expect(db.users).toHaveLength(0);
  });

  it('repassa o erro de e-mail duplicado que o banco detecta numa corrida', async () => {
    const { service, db } = setup();
    vi.spyOn(db.usersRepository, 'create').mockRejectedValueOnce(new EmailAlreadyExistsError());

    await expect(service.createUser(trainer)).rejects.toBeInstanceOf(EmailAlreadyExistsError);
  });

  it('usa a unidade de carga informada', async () => {
    const { service } = setup();
    const created = await service.createUser({ ...trainer, loadUnit: 'LBS' });
    expect(created.loadUnit).toBe('LBS');
  });
});

describe('IdentityService.registerTrainer', () => {
  const command: RegisterTrainerCommand = {
    name: 'João Silva',
    email: 'joao@exemplo.com',
    password: 'Senha1234',
    timezone: 'America/Sao_Paulo',
    cref: '123456-G/SP',
    specialties: ['Hipertrofia', 'Força', 'Hipertrofia'],
  };

  it('cria usuário TRAINER, perfil com CREF e os dois consentimentos nas versões vigentes', async () => {
    const { service, db } = setup();

    const registered = await service.registerTrainer(command);

    expect(registered).toMatchObject({
      id: 'id-1',
      role: 'TRAINER',
      emailVerified: false,
      trainerProfile: { cref: '123456-G/SP', specialties: ['Hipertrofia', 'Força'] },
    });
    expect(db.trainerProfiles).toEqual([
      { userId: 'id-1', cref: '123456-G/SP', specialties: ['Hipertrofia', 'Força'], plan: 'PRO' },
    ]);
    expect(db.consentRows).toEqual([
      {
        id: 'id-2',
        userId: 'id-1',
        type: 'TERMS_OF_USE',
        version: '2026-11-01',
        grantedAt: new Date(NOW),
      },
      {
        id: 'id-3',
        userId: 'id-1',
        type: 'PRIVACY_POLICY',
        version: '2026-11-01',
        grantedAt: new Date(NOW),
      },
    ]);
    expect(db.uow.run).toHaveBeenCalledTimes(1);
  });

  it('não deixa usuário pela metade se a versão dos termos não estiver configurada', async () => {
    const { service, db } = setup();
    delete db.settingValues.privacyPolicyVersion;

    await expect(service.registerTrainer(command)).rejects.toBeInstanceOf(
      MissingSystemSettingError,
    );
    expect(db.users).toEqual([]);
    expect(db.trainerProfiles).toEqual([]);
    expect(db.consentRows).toEqual([]);
  });

  it('recusa e-mail duplicado sem criar segundo perfil', async () => {
    const { service, db } = setup();
    await service.registerTrainer(command);

    await expect(
      service.registerTrainer({ ...command, email: 'JOAO@exemplo.com' }),
    ).rejects.toBeInstanceOf(EmailAlreadyExistsError);
    expect(db.trainerProfiles).toHaveLength(1);
    expect(db.consentRows).toHaveLength(2);
  });
});
