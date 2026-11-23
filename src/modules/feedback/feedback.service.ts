import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  CLOCK,
  ID_GENERATOR,
  type Clock,
  type IdGenerator,
} from '../../platform/clock-and-ids/index.js';
import { APP_CONFIG, type AppConfig } from '../../platform/config/index.js';
import { UnitOfWork } from '../../platform/database/index.js';
import { MAILER, type Mailer } from '../../platform/mail/index.js';
import type { AuthenticatedUser } from '../../shared-kernel/auth/index.js';
import { IdentityQueries } from '../identity/index.js';
import { FeedbackRepository } from './feedback.repository.js';
import type { SendFeedbackInput } from './schemas/feedback.schema.js';

const CATEGORY_LABELS: Record<SendFeedbackInput['category'], string> = {
  BUG: 'Problema',
  SUGGESTION: 'Sugestão',
  QUESTION: 'Dúvida',
  OTHER: 'Outro',
};

/**
 * Feedback do beta: grava para a triagem e avisa a caixa do suporte. Falha no e-mail não perde o
 * feedback (já está no banco) nem devolve erro a quem enviou.
 */
@Injectable()
export class FeedbackService {
  private readonly logger = new Logger(FeedbackService.name);

  constructor(
    private readonly uow: UnitOfWork,
    private readonly feedback: FeedbackRepository,
    private readonly identity: IdentityQueries,
    @Inject(MAILER) private readonly mailer: Mailer,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(ID_GENERATOR) private readonly ids: IdGenerator,
  ) {}

  async send(
    user: AuthenticatedUser,
    input: SendFeedbackInput,
    source: { client: 'WEB' | 'MOBILE'; appVersion: string | null },
  ): Promise<{ id: string; createdAt: string }> {
    const id = this.ids.next();
    const createdAt = this.clock.now();
    await this.uow.run((tx) =>
      this.feedback.create(tx, {
        id,
        userId: user.id,
        category: input.category,
        message: input.message,
        screen: input.screen ?? null,
        client: source.client,
        appVersion: source.appVersion,
        createdAt,
      }),
    );
    if (this.config.supportEmail) {
      const author = (await this.identity.getUserSummaries([user.id])).get(user.id);
      await this.mailer
        .send({
          template: 'feedback',
          to: this.config.supportEmail,
          subject: `[Feedback] ${CATEGORY_LABELS[input.category]} de ${author?.name ?? 'usuário'}`,
          actionUrl: '',
          text: [
            `Categoria: ${CATEGORY_LABELS[input.category]}`,
            `De: ${author?.name ?? '?'} (${user.role === 'TRAINER' ? 'treinador' : 'aluno'}, id ${user.id})`,
            `Onde: ${source.client === 'WEB' ? 'painel web' : 'app'}${source.appVersion ? ` ${source.appVersion}` : ''}${input.screen ? `, tela ${input.screen}` : ''}`,
            `Id do feedback: ${id}`,
            '',
            input.message,
          ].join('\n'),
        })
        .catch((error: unknown) =>
          this.logger.warn({ msg: 'e-mail de feedback não enviado', feedbackId: id, err: error }),
        );
    }
    return { id, createdAt: createdAt.toISOString() };
  }
}
