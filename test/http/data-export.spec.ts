import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import request from 'supertest';
import type { FakeObjectStorage } from '../../src/modules/files/__tests__/in-memory-files.js';
import type { InMemoryIdentity } from '../../src/modules/identity/__tests__/in-memory-identity.js';
import { DataExportJob } from '../../src/modules/identity/data-export.job.js';
import { IdentityPersonalData } from '../../src/modules/identity/identity-personal-data.js';
import { FixedClock } from '../../src/platform/clock-and-ids/index.js';
import type { DomainEvent } from '../../src/platform/outbox/index.js';
import { startIdentityApi } from './identity-app.js';

describe('exportação dos dados do titular (HTTP + job)', () => {
  let app: NestFastifyApplication;
  let db: InMemoryIdentity;
  let storage: FakeObjectStorage;
  let outbox: DomainEvent[];
  let token: string;
  const clock = new FixedClock('2026-11-23T12:00:00Z');
  const http = () => request(app.getHttpServer());
  const bearer = () => ({ Authorization: `Bearer ${token}` });

  const login = async () => {
    token = (
      await http()
        .post('/v1/auth/login')
        .send({ email: 'ana@exemplo.com', password: 'Senha1234' })
        .expect(200)
    ).body.data.accessToken as string;
  };
  /** O access token dura minutos: depois de mexer no relógio, entra de novo. */
  const at = async (instant: string) => {
    clock.set(new Date(instant));
    await login();
  };

  beforeEach(async () => {
    clock.set(new Date('2026-11-23T12:00:00Z'));
    ({ app, db, storage, outbox } = await startIdentityApi({ clock }));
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

  /** O job como o worker roda, com seções falsas no lugar das dos outros módulos. */
  function job() {
    const original = app.get(DataExportJob);
    const sources = [{ section: 'treinos', collect: vi.fn(() => Promise.resolve([{ rpe: 8 }])) }];
    const account = app.get(IdentityPersonalData);
    vi.spyOn(account, 'collect').mockResolvedValue({ name: 'Ana', email: 'ana@exemplo.com' });
    Object.assign(original, { sources });
    return { run: (payload: unknown) => original.run(payload), sources };
  }

  it('senha errada é 422 no campo; certa responde 202 e grava o evento', async () => {
    const wrong = await http()
      .post('/v1/me/data-export')
      .set(bearer())
      .send({ password: 'Errada123' })
      .expect(422);
    expect(wrong.body.error.details[0].field).toBe('password');
    expect(db.dataExports).toHaveLength(0);

    const res = await http()
      .post('/v1/me/data-export')
      .set(bearer())
      .send({ password: 'Senha1234' })
      .expect(202);
    expect(res.body.data).toMatchObject({
      status: 'PENDING',
      requestedAt: '2026-11-23T12:00:00.000Z',
      downloadUrl: null,
    });
    expect(outbox.at(-1)).toEqual({
      type: 'DataExportRequested',
      payload: { exportId: res.body.data.id, userId: expect.any(String) },
    });
  });

  it('um pedido por período: o segundo é 429 com quanto falta', async () => {
    await http().post('/v1/me/data-export').set(bearer()).send({ password: 'Senha1234' });
    await job().run({ exportId: db.dataExports[0]!.id });

    await at('2026-11-23T18:00:00Z');
    const res = await http()
      .post('/v1/me/data-export')
      .set(bearer())
      .send({ password: 'Senha1234' })
      .expect(429);
    expect(res.body.error).toMatchObject({
      code: 'DATA_EXPORT_TOO_SOON',
      details: [{ retryAfterSeconds: 18 * 3600 }],
    });

    await at('2026-11-24T12:00:01Z');
    await http()
      .post('/v1/me/data-export')
      .set(bearer())
      .send({ password: 'Senha1234' })
      .expect(202);
  });

  it('o job grava o arquivo com as seções, avisa por e-mail e o GET dá o link curto', async () => {
    await http().post('/v1/me/data-export').set(bearer()).send({ password: 'Senha1234' });
    const exportId = db.dataExports[0]!.id;
    const pending = await http().get('/v1/me/data-export').set(bearer()).expect(200);
    expect(pending.body.data.status).toBe('PENDING');

    const worker = job();
    await worker.run({ exportId });

    const row = db.dataExports[0]!;
    expect(row).toMatchObject({ status: 'READY', expiresAt: new Date('2026-11-30T12:00:00Z') });
    const file = storage.objects.get(row.fileKey!);
    expect(file?.contentType).toBe('application/json');
    const document = JSON.parse(new TextDecoder().decode(file!.bytes)) as Record<string, unknown>;
    expect(document).toMatchObject({
      formato: 'fittrack-dados-pessoais',
      conta: { name: 'Ana', email: 'ana@exemplo.com' },
      treinos: [{ rpe: 8 }],
    });
    expect(worker.sources[0]!.collect).toHaveBeenCalledWith({
      id: row.userId,
      role: 'STUDENT',
    });
    expect(db.sentMail.at(-1)).toMatchObject({
      template: 'data-export-ready',
      to: 'ana@exemplo.com',
      actionUrl: 'fittrack://perfil/privacidade',
    });

    const ready = await http().get('/v1/me/data-export').set(bearer()).expect(200);
    expect(ready.body.data).toMatchObject({
      status: 'READY',
      sizeBytes: file!.bytes.length,
      downloadUrl: expect.stringContaining(`${row.fileKey}?download&expires=900`),
    });

    // Rodar de novo (entrega repetida pelo pg-boss) não regrava nem manda outro e-mail.
    const mails = db.sentMail.length;
    await worker.run({ exportId });
    expect(db.sentMail).toHaveLength(mails);

    await at('2026-11-30T12:00:00Z');
    const expired = await http().get('/v1/me/data-export').set(bearer()).expect(200);
    expect(expired.body.data).toMatchObject({ status: 'EXPIRED', downloadUrl: null });
  });

  it('sem pedido o GET devolve null', async () => {
    const res = await http().get('/v1/me/data-export').set(bearer()).expect(200);
    expect(res.body.data).toBeNull();
  });
});
