import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import request from 'supertest';
import type { InMemoryIdentity } from '../../src/modules/identity/__tests__/in-memory-identity.js';
import type { InMemoryInvites } from '../../src/modules/linking/__tests__/in-memory-invites.js';
import type { InMemoryLinks } from '../../src/modules/linking/__tests__/in-memory-links.js';
import { startIdentityApi } from './identity-app.js';

const student = {
  name: 'Carlos Eduardo',
  email: 'Carlos@Exemplo.com',
  password: 'Senha1234',
  birthDate: '1998-04-02',
  timezone: 'America/Sao_Paulo',
  loadUnit: 'KG',
  acceptedTerms: true,
};

describe('POST /v1/auth/register/student (HTTP)', () => {
  let app: NestFastifyApplication;
  let db: InMemoryIdentity;
  let invites: InMemoryInvites;
  let links: InMemoryLinks;
  const http = () => request(app.getHttpServer());

  async function trainerInviteToken(): Promise<{ token: string; inviteId: string }> {
    await http()
      .post('/v1/auth/register/trainer')
      .send({
        name: 'João Silva',
        email: 'joao@exemplo.com',
        password: 'Senha1234',
        timezone: 'America/Sao_Paulo',
        cref: '123456-G/SP',
        specialties: ['Hipertrofia'],
        acceptedTerms: true,
      })
      .expect(201);
    const login = await http()
      .post('/v1/auth/login')
      .send({ email: 'joao@exemplo.com', password: 'Senha1234' })
      .expect(200);
    const invite = await http()
      .post('/v1/invites')
      .set('Authorization', `Bearer ${login.body.data.accessToken as string}`)
      .send({})
      .expect(201);
    return {
      token: (invite.body.data.url as string).split('/convite/')[1] ?? '',
      inviteId: invite.body.data.id as string,
    };
  }

  beforeEach(async () => {
    ({ app, db, invites, links } = await startIdentityApi());
  });

  afterEach(async () => {
    await app?.close();
  });

  it('sem convite cria aluno autônomo, com perfil, consentimento LGPD e verificação', async () => {
    const res = await http().post('/v1/auth/register/student').send(student).expect(201);

    expect(res.body.data).toEqual({
      userId: expect.stringMatching(/^[0-9a-f-]{36}$/),
      name: 'Carlos Eduardo',
      email: 'carlos@exemplo.com',
      role: 'STUDENT',
      emailVerified: false,
      emailVerificationSent: true,
      link: null,
    });
    const userId = res.body.data.userId as string;
    expect(db.studentProfiles).toEqual([{ userId, birthDate: new Date('1998-04-02T00:00:00Z') }]);
    expect(
      db.consentRows.filter((c) => c.userId === userId).map((c) => [c.type, c.version]),
    ).toEqual([
      ['TERMS_OF_USE', '2026-11-01'],
      ['PRIVACY_POLICY', '2026-11-01'],
    ]);
    expect(db.sentMail.at(-1)).toMatchObject({
      template: 'email-verification',
      to: 'carlos@exemplo.com',
    });
    expect(links.rows).toEqual([]);
  });

  it('com convite cria a conta já vinculada ao treinador e marca o convite como usado', async () => {
    const { token, inviteId } = await trainerInviteToken();

    const res = await http()
      .post('/v1/auth/register/student')
      .send({ ...student, inviteToken: token })
      .expect(201);

    expect(res.body.data.link).toEqual({
      id: expect.any(String),
      status: 'ACTIVE',
      startedAt: expect.any(String),
      trainer: {
        id: expect.any(String),
        name: 'João Silva',
        cref: '123456-G/SP',
        specialties: ['Hipertrofia'],
      },
    });
    expect(links.rows).toEqual([
      expect.objectContaining({ studentId: res.body.data.userId, inviteId, status: 'ACTIVE' }),
    ]);
    expect(invites.rows[0]).toMatchObject({ status: 'USED', usedById: res.body.data.userId });
  });

  it('convite inválido recusa o cadastro inteiro: nenhuma conta é criada', async () => {
    const { token, inviteId } = await trainerInviteToken();
    invites.markUsed(inviteId, 'outro-aluno', new Date('2026-11-20T12:00:00Z'));
    const accountsBefore = db.users.length;

    const used = await http()
      .post('/v1/auth/register/student')
      .send({ ...student, inviteToken: token })
      .expect(409);
    const unknown = await http()
      .post('/v1/auth/register/student')
      .send({ ...student, inviteToken: 'nao-existe' })
      .expect(404);

    expect(used.body.error.code).toBe('INVITE_USED');
    expect(unknown.body.error.code).toBe('NOT_FOUND');
    expect(db.users).toHaveLength(accountsBefore);
  });

  it('fuso inválido, data inexistente ou futura e falta de aceite respondem 422', async () => {
    const res = await http()
      .post('/v1/auth/register/student')
      .send({ ...student, timezone: 'Lua/Base', birthDate: '2001-02-30', acceptedTerms: false })
      .expect(422);
    const fields = (res.body.error.details as { field: string }[]).map(({ field }) => field);
    expect(fields).toEqual(expect.arrayContaining(['timezone', 'birthDate', 'acceptedTerms']));

    const future = await http()
      .post('/v1/auth/register/student')
      .send({ ...student, birthDate: '2999-01-01' })
      .expect(422);
    expect(future.body.error.details).toEqual([expect.objectContaining({ field: 'birthDate' })]);
  });

  it('senha fraca responde 422 no campo password e e-mail repetido 409', async () => {
    const weak = await http()
      .post('/v1/auth/register/student')
      .send({ ...student, password: 'semnumero' })
      .expect(422);
    expect(weak.body.error.details).toEqual([
      expect.objectContaining({ field: 'password', rule: 'number' }),
    ]);

    await http().post('/v1/auth/register/student').send(student).expect(201);
    const duplicate = await http()
      .post('/v1/auth/register/student')
      .send({ ...student, email: 'CARLOS@exemplo.com' })
      .expect(409);
    expect(duplicate.body.error.code).toBe('EMAIL_ALREADY_EXISTS');
  });
});
