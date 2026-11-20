import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import request from 'supertest';
import type { InMemoryInvites } from '../../src/modules/linking/__tests__/in-memory-invites.js';
import { INVITE_RATE_LIMITS } from '../../src/platform/rate-limit/index.js';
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

describe('GET /v1/invites/resolve (HTTP)', () => {
  let app: NestFastifyApplication;
  let invites: InMemoryInvites;
  let trainerToken: string;
  const http = () => request(app.getHttpServer());
  const createInvite = async () => {
    const res = await http()
      .post('/v1/invites')
      .set('Authorization', `Bearer ${trainerToken}`)
      .send({ email: 'carlos@exemplo.com' })
      .expect(201);
    const data = res.body.data as { id: string; url: string; code: string };
    return { ...data, token: data.url.split('/convite/')[1] ?? '' };
  };

  beforeEach(async () => {
    ({ app, invites } = await startIdentityApi());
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

  it('é público e devolve só o id do convite e o cartão do treinador', async () => {
    const invite = await createInvite();

    const byToken = await http().get(`/v1/invites/resolve?token=${invite.token}`).expect(200);
    const byCode = await http().get(`/v1/invites/resolve?code=${invite.code}`).expect(200);

    const expected = {
      data: {
        inviteId: invite.id,
        trainer: { name: 'João Silva', cref: '123456-G/SP', specialties: ['Hipertrofia'] },
      },
    };
    expect(byToken.body).toEqual(expected);
    expect(byCode.body).toEqual(expected);
  });

  it('revogado, usado e inexistente: mesmo formato de erro, muda só o código', async () => {
    const revoked = await createInvite();
    await http()
      .delete(`/v1/invites/${revoked.id}`)
      .set('Authorization', `Bearer ${trainerToken}`)
      .expect(204);
    const used = await createInvite();
    invites.markUsed(
      used.id,
      '00000000-0000-7000-8000-0000000000cc',
      new Date('2026-11-20T12:00:00Z'),
    );

    const responses = [
      await http().get(`/v1/invites/resolve?token=${revoked.token}`).expect(410),
      await http().get(`/v1/invites/resolve?token=${used.token}`).expect(409),
      await http().get('/v1/invites/resolve?token=nao-existe').expect(404),
    ];

    expect(responses.map((res) => (res.body as { error: { code: string } }).error.code)).toEqual([
      'INVITE_REVOKED',
      'INVITE_USED',
      'NOT_FOUND',
    ]);
    for (const res of responses) {
      expect(Object.keys(res.body.error as object).sort()).toEqual(['code', 'message', 'traceId']);
    }
  });

  it('exige token ou code, não os dois', async () => {
    await http().get('/v1/invites/resolve').expect(422);
    await http().get('/v1/invites/resolve?token=a&code=b').expect(422);
  });

  it('tem limite de taxa próprio (20 a cada 15 minutos)', async () => {
    for (let i = 0; i < INVITE_RATE_LIMITS.lookup.limit; i++) {
      await http().get('/v1/invites/resolve?code=XX-000000').expect(404);
    }

    const res = await http().get('/v1/invites/resolve?code=XX-000000').expect(429);
    expect(res.body.error.code).toBe('RATE_LIMITED');
  });
});
