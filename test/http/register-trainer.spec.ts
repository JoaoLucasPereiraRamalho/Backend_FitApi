import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import request from 'supertest';
import type { InMemoryIdentity } from '../../src/modules/identity/__tests__/in-memory-identity.js';
import { startIdentityApi } from './identity-app.js';

// Sobe o processo api com os repositórios de identity em memória: cobre rota, validação,
// filtro de erros e envelope. O mesmo fluxo contra o PostgreSQL fica em test/integration.

const validBody = {
  name: 'João Silva',
  email: 'Joao@Exemplo.com',
  password: 'Senha1234',
  timezone: 'America/Sao_Paulo',
  loadUnit: 'KG',
  cref: '123456-g/sp',
  specialties: ['Hipertrofia', 'Força'],
  acceptedTerms: true,
};

describe('POST /v1/auth/register/trainer (HTTP)', () => {
  let app: NestFastifyApplication;
  let db: InMemoryIdentity;
  const http = () => request(app.getHttpServer());

  beforeEach(async () => {
    ({ app, db } = await startIdentityApi());
  });

  afterEach(async () => {
    await app?.close();
  });

  it('responde 201 com o usuário criado, emailVerified=false e o e-mail de verificação enviado', async () => {
    const res = await http().post('/v1/auth/register/trainer').send(validBody).expect(201);

    expect(res.body).toEqual({
      data: {
        userId: expect.stringMatching(/^[0-9a-f-]{36}$/),
        name: 'João Silva',
        email: 'joao@exemplo.com',
        role: 'TRAINER',
        emailVerified: false,
        emailVerificationSent: true,
        trainerProfile: { cref: '123456-G/SP', specialties: ['Hipertrofia', 'Força'] },
      },
    });
    expect(JSON.stringify(res.body)).not.toMatch(/Senha1234|argon2/);
    expect(db.sentMail).toEqual([
      expect.objectContaining({
        template: 'email-verification',
        to: 'joao@exemplo.com',
        actionUrl: expect.stringMatching(/^http:\/\/painel\.teste\/verificar-email\?token=/),
      }),
    ]);
    expect(db.consentRows.map((consent) => consent.type)).toEqual([
      'TERMS_OF_USE',
      'PRIVACY_POLICY',
    ]);
  });

  it('responde 409 EMAIL_ALREADY_EXISTS para e-mail que já tem conta, com outra caixa', async () => {
    await http().post('/v1/auth/register/trainer').send(validBody).expect(201);

    const res = await http()
      .post('/v1/auth/register/trainer')
      .send({ ...validBody, email: 'JOAO@exemplo.COM' })
      .expect(409);

    expect(res.body.error).toMatchObject({ code: 'EMAIL_ALREADY_EXISTS' });
    expect(db.users).toHaveLength(1);
  });

  it('responde 422 com erro por campo e não grava nada', async () => {
    const res = await http()
      .post('/v1/auth/register/trainer')
      .send({
        ...validBody,
        email: 'não é e-mail',
        password: 'semnumero',
        timezone: 'Lua/Base',
        cref: '123',
        acceptedTerms: false,
      })
      .expect(422);

    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    const fields = (res.body.error.details as { field: string; rule: string }[]).map(
      ({ field, rule }) => `${field}:${rule}`,
    );
    expect(fields).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/^email:/),
        'password:number',
        expect.stringMatching(/^timezone:/),
        expect.stringMatching(/^cref:/),
        expect.stringMatching(/^acceptedTerms:/),
      ]),
    );
    expect(db.users).toHaveLength(0);
  });

  it('exige os campos obrigatórios', async () => {
    const res = await http().post('/v1/auth/register/trainer').send({}).expect(422);
    const fields = (res.body.error.details as { field: string }[]).map(({ field }) => field);
    expect(fields).toEqual(
      expect.arrayContaining(['name', 'email', 'password', 'timezone', 'cref', 'acceptedTerms']),
    );
  });
});
