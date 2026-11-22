import { generateKeyPairSync } from 'node:crypto';
import { loadConfig } from '../../../platform/config/index.js';
import { SequentialIdGenerator, type Clock } from '../../../platform/clock-and-ids/index.js';
import type { TransactionContext, UnitOfWork } from '../../../platform/database/index.js';
import type { Mailer, MailMessage } from '../../../platform/mail/index.js';
import type { AuthenticatedUser } from '../../../shared-kernel/auth/index.js';
import type { IdentityQueries } from '../../identity/index.js';
import { hashInviteToken } from '../invite-secrets.js';
import { InvitesService } from '../invites.service.js';
import { InMemoryInvites } from './in-memory-invites.js';

class SteppingClock implements Clock {
  constructor(private current = Date.parse('2026-11-20T12:00:00Z')) {}
  now(): Date {
    return new Date(this.current);
  }
  advanceDays(days: number): void {
    this.current += days * 86_400_000;
  }
}

const trainer: AuthenticatedUser = {
  id: '00000000-0000-7000-8000-00000000000a',
  role: 'TRAINER',
  sessionId: '00000000-0000-7000-8000-0000000000aa',
};
const otherTrainer: AuthenticatedUser = { ...trainer, id: '00000000-0000-7000-8000-00000000000b' };

function setup() {
  const db = new InMemoryInvites();
  const clock = new SteppingClock();
  const sent: MailMessage[] = [];
  const mailer: Mailer = { send: (message) => Promise.resolve(void sent.push(message)) };
  const deletedTrainers = new Set<string>();
  const identity = {
    getTrainerCard: (id: string) =>
      Promise.resolve(
        deletedTrainers.has(id)
          ? null
          : {
              id,
              name: 'João Silva',
              timezone: 'America/Sao_Paulo',
              cref: '123456-G/SP',
              specialties: ['Força'],
            },
      ),
    getInviteExpiresInDays: () => Promise.resolve(7),
  } as unknown as IdentityQueries;
  const uow = {
    run: <T>(work: (tx: TransactionContext) => Promise<T>) => work({} as TransactionContext),
  } as unknown as UnitOfWork;
  const config = loadConfig({
    DATABASE_URL: 'postgresql://localhost/x',
    STORAGE_BUCKET: 'fittrack-teste',
    STORAGE_ACCESS_KEY_ID: 'teste',
    STORAGE_SECRET_ACCESS_KEY: 'teste-segredo',
    FIELD_ENCRYPTION_KEYS: 'k1:AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=',
    FIELD_ENCRYPTION_ACTIVE_KEY: 'k1',
    WEB_APP_URL: 'https://painel.fittrack.app',
    JWT_PRIVATE_KEY: generateKeyPairSync('ed25519')
      .privateKey.export({ type: 'pkcs8', format: 'pem' })
      .toString(),
  });
  const ids = new SequentialIdGenerator(
    Array.from(
      { length: 50 },
      (_, i) => `00000000-0000-7000-8000-${String(i + 1).padStart(12, '0')}`,
    ),
  );
  const service = new InvitesService(uow, db.repository, identity, mailer, config, clock, ids);
  return { db, clock, sent, service, deletedTrainers };
}

describe('InvitesService', () => {
  it('cria convite de 7 dias com link, QR e código; o banco guarda só o hash do token', async () => {
    const { service, db } = setup();

    const invite = await service.create(trainer);

    expect(invite).toMatchObject({
      status: 'PENDING',
      invitedEmail: null,
      createdAt: new Date('2026-11-20T12:00:00Z'),
      expiresAt: new Date('2026-11-27T12:00:00Z'),
      code: expect.stringMatching(/^JS-[0-9A-Z]{6}$/),
    });
    const token = invite.url.split('/convite/')[1] ?? '';
    expect(invite.url).toBe(`https://painel.fittrack.app/convite/${token}`);
    expect(invite.qrPayload).toBe(invite.url);
    expect(db.rows[0]?.tokenHash).toBe(hashInviteToken(token));
    expect(JSON.stringify(db.rows)).not.toContain(token);
  });

  it('com e-mail, manda o convite com o link e o código', async () => {
    const { service, sent } = setup();

    const invite = await service.create(trainer, ' Carlos@Exemplo.com ');

    expect(invite.invitedEmail).toBe('carlos@exemplo.com');
    expect(sent).toEqual([
      expect.objectContaining({
        template: 'invite',
        to: 'carlos@exemplo.com',
        actionUrl: invite.url,
        text: expect.stringContaining(invite.code),
      }),
    ]);
  });

  it('o convite expira depois de 7 dias e aparece como EXPIRED na lista', async () => {
    const { service, clock } = setup();
    await service.create(trainer);

    clock.advanceDays(6);
    expect((await service.list(trainer, { limit: 20 })).data[0]?.status).toBe('PENDING');

    clock.advanceDays(1);
    const all = await service.list(trainer, { limit: 20 });
    expect(all.data[0]?.status).toBe('EXPIRED');
    expect((await service.list(trainer, { limit: 20, status: 'PENDING' })).data).toEqual([]);
    expect((await service.list(trainer, { limit: 20, status: 'EXPIRED' })).data).toHaveLength(1);
  });

  it('lista só os convites do treinador, mais novos primeiro, com cursor', async () => {
    const { service, clock } = setup();
    for (let i = 0; i < 3; i++) {
      await service.create(trainer);
      clock.advanceDays(0.01);
    }
    await service.create(otherTrainer);

    const first = await service.list(trainer, { limit: 2 });
    const second = await service.list(trainer, { limit: 2, cursor: first.page.nextCursor ?? '' });

    expect(first.data).toHaveLength(2);
    expect(first.page.hasMore).toBe(true);
    expect(second.data).toHaveLength(1);
    expect(second.page).toMatchObject({ hasMore: false, nextCursor: null });
    const dates = [...first.data, ...second.data].map((invite) => invite.createdAt.getTime());
    expect(dates).toEqual([...dates].sort((a, b) => b - a));
  });

  it('revoga convite pendente; revogar de novo não muda nada', async () => {
    const { service, db } = setup();
    const invite = await service.create(trainer);

    await service.revoke(trainer, invite.id);
    await service.revoke(trainer, invite.id);

    expect(db.rows[0]).toMatchObject({ status: 'REVOKED', revokedAt: expect.any(Date) });
    expect((await service.list(trainer, { limit: 20, status: 'REVOKED' })).data).toHaveLength(1);
  });

  it('não revoga convite usado (409) nem vencido (410)', async () => {
    const { service, db, clock } = setup();
    const used = await service.create(trainer);
    db.markUsed(used.id, '00000000-0000-7000-8000-0000000000cc', clock.now());
    const old = await service.create(trainer);
    clock.advanceDays(8);

    await expect(service.revoke(trainer, used.id)).rejects.toMatchObject({ code: 'INVITE_USED' });
    await expect(service.revoke(trainer, old.id)).rejects.toMatchObject({ code: 'INVITE_EXPIRED' });
  });

  it('convite de outro treinador responde 404, como se não existisse', async () => {
    const { service } = setup();
    const invite = await service.create(trainer);

    await expect(service.revoke(otherTrainer, invite.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});

describe('InvitesService.resolve', () => {
  const tokenOf = (url: string) => url.split('/convite/')[1] ?? '';

  it('convite válido devolve só o id e o cartão público do treinador', async () => {
    const { service } = setup();
    const invite = await service.create(trainer, 'carlos@exemplo.com');

    const byToken = await service.resolve({ token: tokenOf(invite.url) });
    const byCode = await service.resolve({ code: invite.code.toLowerCase().replace('-', '') });

    const expected = {
      inviteId: invite.id,
      trainer: { name: 'João Silva', cref: '123456-G/SP', specialties: ['Força'] },
    };
    expect(byToken).toEqual(expected);
    expect(byCode).toEqual(expected);
    expect(JSON.stringify(byToken)).not.toContain('carlos@exemplo.com');
  });

  it('vencido responde 410 INVITE_EXPIRED', async () => {
    const { service, clock } = setup();
    const invite = await service.create(trainer);
    clock.advanceDays(7);

    await expect(service.resolve({ token: tokenOf(invite.url) })).rejects.toMatchObject({
      code: 'INVITE_EXPIRED',
      httpStatus: 410,
    });
  });

  it('revogado responde 410 INVITE_REVOKED', async () => {
    const { service } = setup();
    const invite = await service.create(trainer);
    await service.revoke(trainer, invite.id);

    await expect(service.resolve({ token: tokenOf(invite.url) })).rejects.toMatchObject({
      code: 'INVITE_REVOKED',
      httpStatus: 410,
    });
  });

  it('já usado responde 409 INVITE_USED, mesmo que também tenha vencido', async () => {
    const { service, db, clock } = setup();
    const invite = await service.create(trainer);
    db.markUsed(invite.id, '00000000-0000-7000-8000-0000000000cc', clock.now());
    clock.advanceDays(30);

    await expect(service.resolve({ token: tokenOf(invite.url) })).rejects.toMatchObject({
      code: 'INVITE_USED',
      httpStatus: 409,
    });
  });

  it('token ou código inexistente, ou treinador excluído, responde 404', async () => {
    const { service, deletedTrainers } = setup();
    const invite = await service.create(trainer);

    await expect(service.resolve({ token: 'nao-existe' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(service.resolve({ code: 'XX-000000' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    deletedTrainers.add(trainer.id);
    await expect(service.resolve({ token: tokenOf(invite.url) })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});
