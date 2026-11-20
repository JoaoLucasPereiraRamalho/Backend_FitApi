import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import request from 'supertest';
import { AccessTokens } from '../../src/modules/identity/access-tokens.js';
import type { InMemoryIdentity } from '../../src/modules/identity/__tests__/in-memory-identity.js';
import { startIdentityApi } from './identity-app.js';

const trainerAccount = {
  name: 'João Silva',
  email: 'joao@exemplo.com',
  password: 'Senha1234',
  timezone: 'America/Sao_Paulo',
  cref: '123456-G/SP',
  specialties: ['Hipertrofia'],
  acceptedTerms: true,
};

describe('convites do treinador (HTTP)', () => {
  let app: NestFastifyApplication;
  let db: InMemoryIdentity;
  let trainerToken: string;
  const http = () => request(app.getHttpServer());
  const asTrainer = () => ({ Authorization: `Bearer ${trainerToken}` });

  beforeEach(async () => {
    ({ app, db } = await startIdentityApi());
    await http().post('/v1/auth/register/trainer').send(trainerAccount).expect(201);
    const login = await http()
      .post('/v1/auth/login')
      .send({ email: trainerAccount.email, password: trainerAccount.password })
      .expect(200);
    trainerToken = login.body.data.accessToken as string;
  });

  afterEach(async () => {
    await app?.close();
  });

  it('POST /invites responde 201 com link, código, QR, status e validade de 7 dias', async () => {
    const res = await http().post('/v1/invites').set(asTrainer()).send({}).expect(201);

    expect(res.body.data).toEqual({
      id: expect.stringMatching(/^[0-9a-f-]{36}$/),
      code: expect.stringMatching(/^JS-[0-9A-Z]{6}$/),
      url: expect.stringMatching(/^http:\/\/painel\.teste\/convite\/[A-Za-z0-9_-]{43}$/),
      qrPayload: res.body.data.url as string,
      status: 'PENDING',
      invitedEmail: null,
      expiresAt: expect.any(String),
      createdAt: expect.any(String),
    });
    const days =
      (Date.parse(res.body.data.expiresAt as string) -
        Date.parse(res.body.data.createdAt as string)) /
      86_400_000;
    expect(days).toBe(7);
  });

  it('com e-mail, o convite também sai por e-mail', async () => {
    await http()
      .post('/v1/invites')
      .set(asTrainer())
      .send({ email: 'carlos@exemplo.com' })
      .expect(201);

    expect(db.sentMail.at(-1)).toMatchObject({ template: 'invite', to: 'carlos@exemplo.com' });
  });

  it('lista e revoga; o convite revogado sai do filtro PENDING', async () => {
    const created = await http().post('/v1/invites').set(asTrainer()).send({}).expect(201);

    await http()
      .delete(`/v1/invites/${created.body.data.id as string}`)
      .set(asTrainer())
      .expect(204);

    const pending = await http().get('/v1/invites?status=PENDING').set(asTrainer()).expect(200);
    const revoked = await http().get('/v1/invites?status=REVOKED').set(asTrainer()).expect(200);
    expect(pending.body.data).toEqual([]);
    expect(revoked.body).toMatchObject({
      data: [{ id: created.body.data.id, status: 'REVOKED' }],
      page: { hasMore: false, nextCursor: null },
    });
    expect(revoked.body.data[0]).not.toHaveProperty('url');
  });

  it('aluno recebe 403 e sem login 401', async () => {
    const student = (
      await app.get(AccessTokens).sign({
        id: '00000000-0000-7000-8000-0000000000cc',
        role: 'STUDENT',
        sessionId: '00000000-0000-7000-8000-0000000000dd',
      })
    ).token;

    await http().post('/v1/invites').set('Authorization', `Bearer ${student}`).send({}).expect(403);
    await http().get('/v1/invites').expect(401);
  });

  it('convite inexistente responde 404 e id inválido 422', async () => {
    await http()
      .delete('/v1/invites/00000000-0000-7000-8000-000000000099')
      .set(asTrainer())
      .expect(404);
    await http().delete('/v1/invites/abc').set(asTrainer()).expect(422);
    await http().get('/v1/invites?status=OUTRO').set(asTrainer()).expect(422);
  });
});
