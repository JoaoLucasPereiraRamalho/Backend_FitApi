import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import request from 'supertest';
import type { NewFeedback } from '../../src/modules/feedback/feedback.repository.js';
import type { InMemoryIdentity } from '../../src/modules/identity/__tests__/in-memory-identity.js';
import { startIdentityApi } from './identity-app.js';

describe('feedback do beta (HTTP)', () => {
  let app: NestFastifyApplication;
  let db: InMemoryIdentity;
  let feedback: NewFeedback[];
  let token: string;
  const http = () => request(app.getHttpServer());

  beforeEach(async () => {
    ({ app, db, feedback } = await startIdentityApi());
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
    token = (
      await http()
        .post('/v1/auth/login')
        .send({ email: 'ana@exemplo.com', password: 'Senha1234' })
        .expect(200)
    ).body.data.accessToken as string;
  });

  afterEach(async () => {
    await app?.close();
  });

  it('grava para a triagem e avisa o suporte por e-mail', async () => {
    const res = await http()
      .post('/v1/feedback')
      .set('Authorization', `Bearer ${token}`)
      .set('X-Client', 'mobile')
      .set('X-App-Version', '1.2.0')
      .send({ category: 'BUG', message: 'O cronômetro parou no descanso.', screen: '/sessao' })
      .expect(201);

    expect(res.body.data).toEqual({ id: expect.any(String), createdAt: expect.any(String) });
    expect(feedback).toEqual([
      expect.objectContaining({
        id: res.body.data.id,
        category: 'BUG',
        message: 'O cronômetro parou no descanso.',
        screen: '/sessao',
        client: 'MOBILE',
        appVersion: '1.2.0',
      }),
    ]);
    const mail = db.sentMail.at(-1);
    expect(mail).toMatchObject({
      template: 'feedback',
      to: 'suporte@fittrack.teste',
      subject: '[Feedback] Problema de Ana',
    });
    expect(mail?.text).toContain('O cronômetro parou no descanso.');
    expect(mail?.text).toContain('app 1.2.0, tela /sessao');
  });

  it('mensagem curta é 422 no campo; sem sessão é 401', async () => {
    const res = await http()
      .post('/v1/feedback')
      .set('Authorization', `Bearer ${token}`)
      .send({ category: 'SUGGESTION', message: 'oi' })
      .expect(422);
    expect(res.body.error.details[0].field).toBe('message');
    await http().post('/v1/feedback').send({ category: 'BUG', message: 'sem login' }).expect(401);
    expect(feedback).toHaveLength(0);
  });

  it('do painel web (sem X-Client) fica marcado como WEB, sem versão', async () => {
    await http()
      .post('/v1/feedback')
      .set('Authorization', `Bearer ${token}`)
      .send({ category: 'QUESTION', message: 'Como exporto meus dados?' })
      .expect(201);
    expect(feedback[0]).toMatchObject({ client: 'WEB', appVersion: null, screen: null });
  });
});
