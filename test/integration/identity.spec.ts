import 'dotenv/config';
import { Test, type TestingModule } from '@nestjs/testing';
import { AppModule } from '../../src/app.module.js';
import { EmailAlreadyExistsError } from '../../src/modules/identity/identity.errors.js';
import { IdentityService } from '../../src/modules/identity/identity.service.js';
import { FixedClock, UuidV7Generator } from '../../src/platform/clock-and-ids/index.js';
import { PrismaService } from '../../src/platform/database/index.js';

const NOW = new Date('2026-11-20T12:00:00Z');

describe('identity: usuários (PostgreSQL)', () => {
  let prisma: PrismaService;
  let service: IdentityService;
  const ids = new UuidV7Generator(new FixedClock(NOW));
  const emails: string[] = [];

  const uniqueEmail = () => {
    const email = `${ids.next()}@teste.local`;
    emails.push(email);
    return email;
  };

  let moduleRef: TestingModule;

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    await moduleRef.init();
    prisma = moduleRef.get(PrismaService);
    service = moduleRef.get(IdentityService);
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { email: { in: emails } } });
    await moduleRef.close();
  });

  it('grava o usuário com e-mail em minúsculas e hash Argon2id', async () => {
    const email = uniqueEmail();

    const created = await service.createUser({
      name: 'Treinador Teste',
      email: email.toUpperCase(),
      password: 'Senha1234',
      role: 'TRAINER',
      timezone: 'America/Sao_Paulo',
    });

    const row = await prisma.user.findUniqueOrThrow({ where: { id: created.id } });
    expect(row.email).toBe(email);
    expect(row.passwordHash).toMatch(/^\$argon2id\$v=19\$/);
    expect(row.emailVerifiedAt).toBeNull();
  });

  it('o índice único do banco barra o segundo cadastro simultâneo com o mesmo e-mail', async () => {
    const email = uniqueEmail();
    const input = {
      name: 'Treinador Teste',
      email,
      password: 'Senha1234',
      role: 'TRAINER' as const,
      timezone: 'America/Sao_Paulo',
    };

    const results = await Promise.allSettled([
      service.createUser(input),
      service.createUser(input),
    ]);

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    const [rejected] = results.filter((result) => result.status === 'rejected');
    expect(rejected?.reason).toBeInstanceOf(EmailAlreadyExistsError);
    expect(await prisma.user.count({ where: { email } })).toBe(1);
  });
});
