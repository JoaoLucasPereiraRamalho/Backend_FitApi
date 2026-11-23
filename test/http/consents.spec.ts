import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import request from 'supertest';
import type { InMemoryIdentity } from '../../src/modules/identity/__tests__/in-memory-identity.js';
import { startIdentityApi } from './identity-app.js';

describe('consentimentos do titular (HTTP)', () => {
  let app: NestFastifyApplication;
  let db: InMemoryIdentity;
  let student: string;
  let trainer: string;
  const http = () => request(app.getHttpServer());
  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
  const login = async (email: string) =>
    (await http().post('/v1/auth/login').send({ email, password: 'Senha1234' }).expect(200)).body
      .data.accessToken as string;

  beforeEach(async () => {
    ({ app, db } = await startIdentityApi());
    await http()
      .post('/v1/auth/register/student')
      .send({
        name: 'Ana',
        email: 'ana@exemplo.com',
        password: 'Senha1234',
        timezone: 'America/Sao_Paulo',
        acceptedTerms: true,
      })
      .expect(201);
    await http()
      .post('/v1/auth/register/trainer')
      .send({
        name: 'Carla',
        email: 'carla@exemplo.com',
        password: 'Senha1234',
        timezone: 'America/Sao_Paulo',
        cref: '123456-G/SP',
        acceptedTerms: true,
      })
      .expect(201);
    student = await login('ana@exemplo.com');
    trainer = await login('carla@exemplo.com');
  });

  afterEach(async () => {
    await app?.close();
  });

  it('o cadastro deixa termos e política aceitos nas versões vigentes', async () => {
    const res = await http().get('/v1/me/consents').set(bearer(student)).expect(200);
    const terms = db.settingValues.termsOfUseVersion;
    const policy = db.settingValues.privacyPolicyVersion;

    expect(res.body.data).toMatchObject({
      termsOfUseVersion: terms,
      privacyPolicyVersion: policy,
      pending: [],
      consents: [
        { type: 'TERMS_OF_USE', granted: true, version: terms },
        { type: 'PRIVACY_POLICY', granted: true, version: policy },
        { type: 'HEALTH_DATA', granted: false, version: null, grantedAt: null },
        { type: 'COMMUNICATION', granted: false, version: null, grantedAt: null },
      ],
    });
    expect(res.body.data.history).toHaveLength(2);
    // O treinador não tem dados de saúde.
    const mine = await http().get('/v1/me/consents').set(bearer(trainer)).expect(200);
    const types = (mine.body as { data: { consents: { type: string }[] } }).data.consents;
    expect(types.map((c) => c.type)).toEqual(['TERMS_OF_USE', 'PRIVACY_POLICY', 'COMMUNICATION']);
  });

  it('nova versão dos termos pede reaceite; aceitar a versão antiga é conflito', async () => {
    const old = db.settingValues.termsOfUseVersion!;
    db.settingValues.termsOfUseVersion = '2026-12-01';

    const pending = await http().get('/v1/me/consents').set(bearer(student)).expect(200);
    expect(pending.body.data.pending).toEqual(['TERMS_OF_USE']);

    const outdated = await http()
      .post('/v1/me/consents')
      .set(bearer(student))
      .send({ type: 'TERMS_OF_USE', version: old })
      .expect(409);
    expect(outdated.body.error).toMatchObject({
      code: 'CONSENT_VERSION_OUTDATED',
      details: [{ currentVersion: '2026-12-01' }],
    });

    const accepted = await http()
      .post('/v1/me/consents')
      .set(bearer(student))
      .send({ type: 'TERMS_OF_USE', version: '2026-12-01' })
      .expect(200);
    expect(accepted.body.data.pending).toEqual([]);
    expect(accepted.body.data.history[0]).toMatchObject({
      type: 'TERMS_OF_USE',
      version: '2026-12-01',
      revokedAt: null,
    });

    // Repetir o aceite não cria outra linha.
    await http()
      .post('/v1/me/consents')
      .set(bearer(student))
      .send({ type: 'TERMS_OF_USE', version: '2026-12-01' })
      .expect(200);
    expect(db.consentRows.filter((row) => row.type === 'TERMS_OF_USE')).toHaveLength(3);
  });

  it('comunicação e saúde são retiradas e dadas de novo; termos não se retiram', async () => {
    const policy = db.settingValues.privacyPolicyVersion!;
    await http()
      .post('/v1/me/consents')
      .set(bearer(student))
      .send({ type: 'COMMUNICATION', version: policy })
      .expect(200);

    const revoked = await http()
      .delete('/v1/me/consents/COMMUNICATION')
      .set(bearer(student))
      .expect(200);
    expect(revoked.body.data.consents[3]).toEqual({
      type: 'COMMUNICATION',
      granted: false,
      version: null,
      grantedAt: null,
    });
    expect(revoked.body.data.history[0]).toMatchObject({
      type: 'COMMUNICATION',
      revokedAt: expect.any(String),
    });

    const terms = await http()
      .delete('/v1/me/consents/TERMS_OF_USE')
      .set(bearer(student))
      .expect(409);
    expect(terms.body.error.code).toBe('CONSENT_NOT_REVOCABLE');

    const health = await http()
      .post('/v1/me/consents')
      .set(bearer(trainer))
      .send({ type: 'HEALTH_DATA', version: policy })
      .expect(422);
    expect(health.body.error.details[0].field).toBe('type');
  });

  it('tipo desconhecido é 422 e sem sessão é 401', async () => {
    await http().delete('/v1/me/consents/MARKETING').set(bearer(student)).expect(422);
    await http().get('/v1/me/consents').expect(401);
  });
});
