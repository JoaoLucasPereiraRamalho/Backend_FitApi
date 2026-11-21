import { Inject, Injectable } from '@nestjs/common';
import {
  CLOCK,
  ID_GENERATOR,
  type Clock,
  type IdGenerator,
} from '../../platform/clock-and-ids/index.js';
import { FIELD_CIPHER, type FieldCipher } from '../../platform/crypto/index.js';
import { UnitOfWork } from '../../platform/database/index.js';
import type { AuthenticatedUser } from '../../shared-kernel/auth/index.js';
import { ValidationError } from '../../shared-kernel/errors/index.js';
import { HealthDataConsents, IdentityQueries } from '../identity/index.js';
import { LinkingQueries } from '../linking/index.js';
import { toAnamnesisResponse, type AnamnesisResponse } from './anamnesis.mapper.js';
import { AnamnesisRepository, type StoredAnamnesisVersion } from './anamnesis.repository.js';
import { protectContent, revealContent } from './anamnesis-storage.js';
import { HealthDataAudit } from './health-data-audit.js';
import type { SaveAnamnesisInput } from './schemas/anamnesis.schema.js';

/** Anamnese do aluno (dado de saúde, LGPD): versionada; nenhuma versão é alterada depois. */
@Injectable()
export class AnamnesisService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly anamneses: AnamnesisRepository,
    private readonly consents: HealthDataConsents,
    private readonly identity: IdentityQueries,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(ID_GENERATOR) private readonly ids: IdGenerator,
    @Inject(FIELD_CIPHER) private readonly cipher: FieldCipher,
    private readonly linking: LinkingQueries,
    private readonly audit: HealthDataAudit,
  ) {}

  /** Versão atual, ou `null` se o aluno ainda não preencheu. */
  async current(studentId: string): Promise<AnamnesisResponse | null> {
    const version = await this.uow.run((tx) => this.anamneses.findCurrent(tx, studentId));
    return version ? this.respond(version, studentId) : null;
  }

  /**
   * Leitura pelo treinador: só com vínculo ativo (senão 404) e sempre auditada, na mesma
   * transação, quando há anamnese para ler.
   */
  async readByTrainer(
    trainer: AuthenticatedUser,
    studentId: string,
  ): Promise<AnamnesisResponse | null> {
    await this.linking.assertTrainerOwnsStudent(trainer.id, studentId);
    const version = await this.uow.run(async (tx) => {
      const current = await this.anamneses.findCurrent(tx, studentId);
      if (current) {
        await this.audit.recordRead(tx, {
          studentId,
          readerId: trainer.id,
          resource: 'ANAMNESIS',
        });
      }
      return current;
    });
    return version ? this.respond(version, studentId) : null;
  }

  /**
   * Salva uma versão nova. Sem consentimento de dado de saúde ativo, o aluno precisa aceitar
   * agora (`acceptedHealthDataTerms`); o aceite e a versão entram na mesma transação.
   */
  async save(student: AuthenticatedUser, input: SaveAnamnesisInput): Promise<AnamnesisResponse> {
    const { acceptedHealthDataTerms, ...content } = input;
    const now = this.clock.now();
    const version = await this.uow.run(async (tx) => {
      if (!(await this.consents.hasActive(tx, student.id))) {
        if (acceptedHealthDataTerms !== true) {
          throw new ValidationError([
            {
              field: 'acceptedHealthDataTerms',
              rule: 'consent',
              message: 'É preciso autorizar o uso dos dados de saúde.',
            },
          ]);
        }
        await this.consents.grant(tx, { id: this.ids.next(), userId: student.id, now });
      }
      return this.anamneses.addVersion(tx, {
        anamnesisId: this.ids.next(),
        versionId: this.ids.next(),
        studentId: student.id,
        authorId: student.id,
        content: protectContent(content, this.cipher, student.id),
        now,
      });
    });
    return this.respond(version, student.id);
  }

  private async respond(
    version: StoredAnamnesisVersion,
    studentId: string,
  ): Promise<AnamnesisResponse> {
    const authors = await this.identity.getUserSummaries([version.authorId]);
    const author = authors.get(version.authorId) ?? {
      id: version.authorId,
      name: 'Usuário removido',
      role: 'STUDENT' as const,
    };
    const content = revealContent(version.content, this.cipher, studentId);
    return toAnamnesisResponse(content, version, author);
  }
}
