import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import request from 'supertest';
import type { InMemoryIdentity } from '../../src/modules/identity/__tests__/in-memory-identity.js';
import { startIdentityApi } from './identity-app.js';

describe('dados de saúde do aluno (HTTP)', () => {
  let app: NestFastifyApplication;
  let db: InMemoryIdentity;
  const http = () => request(app.getHttpServer());
  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
  const login = async (email: string) =>
    (await http().post('/v1/auth/login').send({ email, password: 'Senha1234' }).expect(200)).body
      .data.accessToken as string;

  let studentToken: string;
  let trainerToken: string;

  beforeEach(async () => {
    ({ app, db } = await startIdentityApi());
    await http()
      .post('/v1/auth/register/student')
      .send({
        name: 'Ana Souza',
        email: 'ana@exemplo.com',
        password: 'Senha1234',
        timezone: 'America/Sao_Paulo',
        acceptedTerms: true,
      })
      .expect(201);
    await http()
      .post('/v1/auth/register/trainer')
      .send({
        name: 'Treinador',
        email: 't@exemplo.com',
        password: 'Senha1234',
        timezone: 'America/Sao_Paulo',
        cref: '123456-G/SP',
        acceptedTerms: true,
      })
      .expect(201);
    studentToken = await login('ana@exemplo.com');
    trainerToken = await login('t@exemplo.com');
  });

  afterEach(async () => {
    await app?.close();
  });

  it('anamnese: null antes, consentimento na primeira gravação, versões depois', async () => {
    const empty = await http().get('/v1/me/anamnesis').set(bearer(studentToken)).expect(200);
    expect(empty.body).toEqual({ data: null });

    const body = { objective: { goal: 'Hipertrofia' }, health: { conditions: ['Asma'] } };
    const missing = await http()
      .put('/v1/me/anamnesis')
      .set(bearer(studentToken))
      .send(body)
      .expect(422);
    expect(missing.body.error.details[0].field).toBe('acceptedHealthDataTerms');

    await http()
      .put('/v1/me/anamnesis')
      .set(bearer(studentToken))
      .send({ ...body, acceptedHealthDataTerms: true })
      .expect(200);
    const second = await http()
      .put('/v1/me/anamnesis')
      .set(bearer(studentToken))
      .send(body)
      .expect(200);

    expect(second.body.data).toMatchObject({
      version: 2,
      health: { conditions: ['Asma'] },
      updatedBy: { name: 'Ana Souza', role: 'STUDENT' },
    });
    expect(db.consentRows.filter((row) => row.type === 'HEALTH_DATA')).toHaveLength(1);
  });

  it('valida o corpo por campo e é só do aluno', async () => {
    const invalid = await http()
      .put('/v1/me/anamnesis')
      .set(bearer(studentToken))
      .send({ health: { currentPains: [{ area: 'Joelho', severity: 12 }] } })
      .expect(422);
    expect(invalid.body.error.details[0].field).toBe('health.currentPains[0].severity');
    await http().get('/v1/me/anamnesis').set(bearer(trainerToken)).expect(403);
  });
});
