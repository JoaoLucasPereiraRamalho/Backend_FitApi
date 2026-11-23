import { FixedClock, SequentialIdGenerator } from '../../../platform/clock-and-ids/index.js';
import type { TransactionContext, UnitOfWork } from '../../../platform/database/index.js';
import type { DomainEvent, OutboxWriter } from '../../../platform/outbox/index.js';
import type { RealtimeEnvelope, RealtimeHub } from '../../../platform/realtime/index.js';
import type { AuthenticatedUser } from '../../../shared-kernel/auth/index.js';
import { NotFoundError } from '../../../shared-kernel/errors/index.js';
import type { LinkingQueries, LinkSummary } from '../../linking/index.js';
import { ConversationReadOnlyError, MessageIdConflictError } from '../messaging.errors.js';
import type { ChatFiles } from '../messaging.ports.js';
import { ValidationError } from '../../../shared-kernel/errors/index.js';
import { MessagingService } from '../messaging.service.js';
import { sendMessageSchema } from '../schemas/messaging.schema.js';
import { InMemoryMessages } from './in-memory-messages.js';

const id = (group: string, n: number) =>
  `00000000-0000-7000-${group}-${String(n).padStart(12, '0')}`;
const TRAINER: AuthenticatedUser = { id: id('8000', 1), role: 'TRAINER', sessionId: 's1' };
const STUDENT: AuthenticatedUser = { id: id('8000', 2), role: 'STUDENT', sessionId: 's2' };
const STRANGER: AuthenticatedUser = { id: id('8000', 9), role: 'TRAINER', sessionId: 's9' };
const msg = (n: number) => id('aa00', n);

function setup() {
  const db = new InMemoryMessages();
  const clock = new FixedClock(new Date('2026-11-22T21:00:00Z'));
  const links: LinkSummary[] = [
    {
      linkId: id('1100', 1),
      trainerId: TRAINER.id,
      studentId: STUDENT.id,
      active: true,
      startedAt: clock.now(),
    },
  ];
  const linking = {
    linksOf: (userId: string) =>
      Promise.resolve(links.filter((l) => l.trainerId === userId || l.studentId === userId)),
    linkById: (linkId: string) => Promise.resolve(links.find((l) => l.linkId === linkId) ?? null),
  } as unknown as LinkingQueries;
  const directory = {
    summariesOf: (ids: string[]) =>
      Promise.resolve(
        new Map(
          ids.map((userId) => [
            userId,
            userId === TRAINER.id
              ? { id: userId, name: 'João Silva', role: 'TRAINER' as const }
              : { id: userId, name: 'Ana Souza', role: 'STUDENT' as const },
          ]),
        ),
      ),
  };
  const events: DomainEvent[] = [];
  const outbox = {
    append: (_tx: unknown, event: DomainEvent) => {
      events.push(event);
      return Promise.resolve('e');
    },
  } as unknown as OutboxWriter;
  const uow = {
    run: <T>(work: (tx: TransactionContext) => Promise<T>) => work({} as TransactionContext),
  } as unknown as UnitOfWork;
  const ids = new SequentialIdGenerator(Array.from({ length: 20 }, (_, i) => id('c000', i + 1)));
  const published: RealtimeEnvelope[] = [];
  const realtime = {
    publish: (envelope: RealtimeEnvelope) => {
      published.push(envelope);
      return Promise.resolve();
    },
  };
  const online = new Set<string>();
  const FILE = id('f100', 1);
  const files: ChatFiles = {
    usable: (fileId, ownerId) =>
      Promise.resolve(
        fileId === FILE && ownerId === STUDENT.id
          ? { fileId, fileName: 'exame.pdf', contentType: 'application/pdf', sizeBytes: 1200 }
          : null,
      ),
    summaries: (ids) =>
      Promise.resolve(
        new Map(
          ids
            .filter((fileId) => fileId === FILE)
            .map((fileId) => [
              fileId,
              { fileId, fileName: 'exame.pdf', contentType: 'application/pdf', sizeBytes: 1200 },
            ]),
        ),
      ),
    downloadUrl: (fileId) =>
      Promise.resolve(fileId === FILE ? { url: 'https://arquivos/exame', expiresAt: 'x' } : null),
  };
  const hub = { isConnected: (userId: string) => online.has(userId) } as unknown as RealtimeHub;
  const service = new MessagingService(
    uow,
    db.repository,
    linking,
    directory,
    outbox,
    clock,
    ids,
    realtime,
    hub,
    files,
  );
  const conversation = async () => (await service.conversations(TRAINER))[0]!.id;
  return { db, clock, links, events, published, online, service, conversation, FILE };
}

describe('chat: conversas e mensagens', () => {
  it('uma conversa por vínculo, a mesma para os dois lados, criada uma vez só', async () => {
    const w = setup();
    const fromTrainer = await w.service.conversations(TRAINER);
    const fromStudent = await w.service.conversations(STUDENT);

    expect(w.db.conversations).toHaveLength(1);
    expect(fromTrainer[0]).toMatchObject({
      participant: { id: STUDENT.id, name: 'Ana Souza', role: 'STUDENT' },
      lastMessage: null,
      unreadCount: 0,
      readOnly: false,
    });
    expect(fromStudent[0]!.id).toBe(fromTrainer[0]!.id);
  });

  it('envia, conta não lidas do outro lado, marca como lida e avisa quem enviou', async () => {
    const w = setup();
    const conversationId = await w.conversation();
    const sent = await w.service.send(STUDENT, conversationId, {
      messageId: msg(1),
      text: 'Consegui aumentar a carga!',
    });
    w.clock.advanceBy(60_000);
    await w.service.send(STUDENT, conversationId, {
      messageId: msg(2),
      text: 'E o joelho está ok.',
    });

    expect(sent).toEqual({
      id: msg(1),
      conversationId,
      sender: { id: STUDENT.id, name: 'Ana Souza', role: 'STUDENT' },
      text: 'Consegui aumentar a carga!',
      attachment: null,
      sentAt: '2026-11-22T21:00:00.000Z',
      readAt: null,
      status: 'SENT',
    });
    expect((await w.service.conversations(TRAINER))[0]).toMatchObject({
      unreadCount: 2,
      lastMessage: { text: 'E o joelho está ok.', fromMe: false },
    });
    expect((await w.service.conversations(STUDENT))[0]!.unreadCount).toBe(0);

    const read = await w.service.read(TRAINER, conversationId, { upToMessageId: msg(1) });
    expect(read.marked).toBe(1);
    expect((await w.service.conversations(TRAINER))[0]!.unreadCount).toBe(1);
    expect(w.events.map((e) => e.type)).toEqual([
      'MessageCreated',
      'MessageCreated',
      'MessageRead',
    ]);
    expect(w.events[0]!.payload).toEqual({
      messageId: msg(1),
      conversationId,
      senderId: STUDENT.id,
      recipientId: TRAINER.id,
      recipientOnline: false,
    });
  });

  it('o evento diz se o destinatário estava conectado (para não mandar push à toa)', async () => {
    const w = setup();
    const conversationId = await w.conversation();
    w.online.add(TRAINER.id);
    await w.service.send(STUDENT, conversationId, { messageId: msg(1), text: 'Oi' });
    expect(w.events[0]!.payload.recipientOnline).toBe(true);
  });

  it('reenviar o mesmo messageId não duplica; com outro texto é conflito', async () => {
    const w = setup();
    const conversationId = await w.conversation();
    const first = await w.service.send(STUDENT, conversationId, { messageId: msg(1), text: 'Oi' });
    w.clock.advanceBy(5_000);
    const again = await w.service.send(STUDENT, conversationId, { messageId: msg(1), text: 'Oi' });

    expect(again).toEqual(first);
    expect(w.db.messages).toHaveLength(1);
    expect(w.events).toHaveLength(1);
    expect(w.published).toHaveLength(1);
    await expect(
      w.service.send(STUDENT, conversationId, { messageId: msg(1), text: 'Outro' }),
    ).rejects.toBeInstanceOf(MessageIdConflictError);
  });

  it('quem não participa recebe 404 em tudo', async () => {
    const w = setup();
    const conversationId = await w.conversation();
    await w.service.send(STUDENT, conversationId, { messageId: msg(1), text: 'Oi' });

    await expect(w.service.history(STRANGER, conversationId, { limit: 20 })).rejects.toBeInstanceOf(
      NotFoundError,
    );
    await expect(
      w.service.send(STRANGER, conversationId, { messageId: msg(2), text: 'Oi' }),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      w.service.read(STRANGER, conversationId, { upToMessageId: msg(1) }),
    ).rejects.toBeInstanceOf(NotFoundError);
    expect(await w.service.conversations(STRANGER)).toEqual([]);
  });

  it('vínculo encerrado: a conversa continua legível, mas não aceita mensagem nova', async () => {
    const w = setup();
    const conversationId = await w.conversation();
    await w.service.send(TRAINER, conversationId, { messageId: msg(1), text: 'Bom treino!' });
    w.links[0]!.active = false;

    await expect(
      w.service.send(STUDENT, conversationId, { messageId: msg(2), text: 'Valeu' }),
    ).rejects.toBeInstanceOf(ConversationReadOnlyError);
    expect((await w.service.history(STUDENT, conversationId, { limit: 20 })).data).toHaveLength(1);
    expect((await w.service.conversations(STUDENT))[0]!.readOnly).toBe(true);
  });

  it('histórico mais recente primeiro, paginado por cursor', async () => {
    const w = setup();
    const conversationId = await w.conversation();
    for (let n = 1; n <= 3; n += 1) {
      await w.service.send(TRAINER, conversationId, { messageId: msg(n), text: `m${n}` });
      w.clock.advanceBy(1_000);
    }
    const first = await w.service.history(STUDENT, conversationId, { limit: 2 });
    const second = await w.service.history(STUDENT, conversationId, {
      limit: 2,
      cursor: first.page.nextCursor!,
    });
    expect(first.data.map((m) => m.text)).toEqual(['m3', 'm2']);
    expect(second.data.map((m) => m.text)).toEqual(['m1']);
    expect(second.page.hasMore).toBe(false);
  });

  it('anexo: só arquivo do remetente; aparece na mensagem e só participante baixa', async () => {
    const w = setup();
    const conversationId = await w.conversation();
    const sent = await w.service.send(STUDENT, conversationId, {
      messageId: msg(1),
      attachmentFileId: w.FILE,
    });
    expect(sent).toMatchObject({
      text: null,
      attachment: { fileId: w.FILE, fileName: 'exame.pdf', contentType: 'application/pdf' },
    });
    expect((await w.service.conversations(TRAINER))[0]!.lastMessage).toMatchObject({
      text: null,
      hasAttachment: true,
    });
    expect(await w.service.attachmentUrl(TRAINER, conversationId, msg(1))).toEqual({
      url: 'https://arquivos/exame',
      expiresAt: 'x',
    });
    await expect(w.service.attachmentUrl(STRANGER, conversationId, msg(1))).rejects.toBeInstanceOf(
      NotFoundError,
    );
    await expect(
      w.service.send(TRAINER, conversationId, { messageId: msg(2), attachmentFileId: w.FILE }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it('texto vazio sem anexo ou com mais de 2.000 caracteres é recusado', () => {
    expect(sendMessageSchema.safeParse({ messageId: msg(1), text: '   ' }).success).toBe(false);
    expect(sendMessageSchema.safeParse({ messageId: msg(1) }).success).toBe(false);
    expect(sendMessageSchema.safeParse({ messageId: msg(1), text: 'a'.repeat(2001) }).success).toBe(
      false,
    );
    expect(sendMessageSchema.safeParse({ messageId: msg(1), text: 'a'.repeat(2000) }).success).toBe(
      true,
    );
  });
});
