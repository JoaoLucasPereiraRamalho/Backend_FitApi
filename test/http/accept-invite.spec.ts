import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import request from 'supertest';
import type { InMemoryInvites } from '../../src/modules/linking/__tests__/in-memory-invites.js';
import type { InMemoryLinks } from '../../src/modules/linking/__tests__/in-memory-links.js';
import { startIdentityApi } from './identity-app.js';

describe('POST /v1/invites/accept (HTTP)', () => {
  let app: NestFastifyApplication;
  let invites: InMemoryInvites;
  let links: InMemoryLinks;
  let trainerToken: string;
  const http = () => request(app.getHttpServer());

  const loginAs = async (email: string) =>
    (await http().post('/v1/auth/login').send({ email, password: 'Senha1234' }).expect(200)).body
      .data.accessToken as string;

  const newStudent = async (email: string) => {
    await http()
      .post('/v1/auth/register/student')
      .send({
        name: 'Carlos',
        email,
        password: 'Senha1234',
        timezone: 'America/Sao_Paulo',
        acceptedTerms: true,
      })
      .expect(201);
    return loginAs(email);
  };

  const newInviteId = async () => {
    const res = await http()
      .post('/v1/invites')
      .set('Authorization', `Bearer ${trainerToken}`)
      .send({})
      .expect(201);
    return res.body.data.id as string;
  };

  const accept = (token: string, inviteId: string) =>
    http().post('/v1/invites/accept').set('Authorization', `Bearer ${token}`).send({ inviteId });

  beforeEach(async () => {
    ({ app, invites, links } = await startIdentityApi());
    await http()
      .post('/v1/auth/register/trainer')
      .send({
        name: 'João Silva',
        email: 'joao@exemplo.com',
        password: 'Senha1234',
        timezone: 'America/Sao_Paulo',
        cref: '123456-G/SP',
        acceptedTerms: true,
      })
      .expect(201);
    trainerToken = await loginAs('joao@exemplo.com');
  });

  afterEach(async () => {
    await app?.close();
  });

  it('aluno autônomo aceita e o vínculo nasce ativo, com o convite usado', async () => {
    const student = await newStudent('carlos@exemplo.com');
    const inviteId = await newInviteId();

    const res = await accept(student, inviteId).expect(201);

    expect(res.body.data).toEqual({
      id: expect.any(String),
      status: 'ACTIVE',
      startedAt: expect.any(String),
      trainer: expect.objectContaining({ name: 'João Silva', cref: '123456-G/SP' }),
    });
    // O aluno vê só o cartão público do treinador (nada de fuso nem outros dados da conta).
    expect(Object.keys(res.body.data.trainer as object).sort()).toEqual([
      'cref',
      'id',
      'name',
      'specialties',
    ]);
    expect(links.rows).toHaveLength(1);
    expect(invites.rows[0]?.status).toBe('USED');
  });

  it('o mesmo convite não serve para outro aluno (409 INVITE_USED)', async () => {
    const first = await newStudent('carlos@exemplo.com');
    const second = await newStudent('bia@exemplo.com');
    const inviteId = await newInviteId();
    await accept(first, inviteId).expect(201);

    const res = await accept(second, inviteId).expect(409);

    expect(res.body.error.code).toBe('INVITE_USED');
  });

  it('aluno com treinador recebe 409 ALREADY_LINKED e o segundo convite continua valendo', async () => {
    const student = await newStudent('carlos@exemplo.com');
    await accept(student, await newInviteId()).expect(201);
    const secondInvite = await newInviteId();

    const res = await accept(student, secondInvite).expect(409);

    expect(res.body.error.code).toBe('ALREADY_LINKED');
    expect(invites.rows.find((invite) => invite.id === secondInvite)?.status).toBe('PENDING');
    expect(links.rows).toHaveLength(1);
  });

  it('só aluno aceita: treinador recebe 403; convite inexistente 404', async () => {
    const inviteId = await newInviteId();
    await accept(trainerToken, inviteId).expect(403);

    const student = await newStudent('carlos@exemplo.com');
    await accept(student, '00000000-0000-7000-8000-000000000099').expect(404);
    await http()
      .post('/v1/invites/accept')
      .set('Authorization', `Bearer ${student}`)
      .send({ inviteId: 'abc' })
      .expect(422);
  });
});
