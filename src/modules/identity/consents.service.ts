import { Inject, Injectable } from '@nestjs/common';
import type { ConsentType } from '../../generated/prisma/client.js';
import {
  CLOCK,
  ID_GENERATOR,
  type Clock,
  type IdGenerator,
} from '../../platform/clock-and-ids/index.js';
import { UnitOfWork, type TransactionContext } from '../../platform/database/index.js';
import type { AuthenticatedUser } from '../../shared-kernel/auth/index.js';
import { ValidationError } from '../../shared-kernel/errors/index.js';
import { ConsentsRepository } from './consents.repository.js';
import { ConsentNotRevocableError, ConsentVersionOutdatedError } from './identity.errors.js';
import type { GrantConsentInput } from './schemas/consents.schema.js';
import { SystemSettingsRepository } from './system-settings.repository.js';

export interface ConsentsView {
  termsOfUseVersion: string;
  privacyPolicyVersion: string;
  pending: ConsentType[];
  consents: {
    type: ConsentType;
    granted: boolean;
    version: string | null;
    grantedAt: string | null;
  }[];
  history: { type: ConsentType; version: string; grantedAt: string; revokedAt: string | null }[];
}

/** Os que o titular pode retirar sem sair da plataforma (LGPD, art. 8º, § 5º). */
const REVOCABLE: ConsentType[] = ['HEALTH_DATA', 'COMMUNICATION'];
const REQUIRED: ConsentType[] = ['TERMS_OF_USE', 'PRIVACY_POLICY'];

/**
 * Consentimentos do titular (GET/POST/DELETE /me/consents). Cada aceite é uma linha nova com a
 * versão vigente; revogar só preenche revokedAt. Termos de uso valem pela versão dos termos; os
 * demais pela versão da política de privacidade, que descreve esses tratamentos.
 */
@Injectable()
export class ConsentsService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly consents: ConsentsRepository,
    private readonly settings: SystemSettingsRepository,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(ID_GENERATOR) private readonly ids: IdGenerator,
  ) {}

  status(user: AuthenticatedUser): Promise<ConsentsView> {
    return this.uow.run((tx) => this.view(tx, user));
  }

  grant(user: AuthenticatedUser, input: GrantConsentInput): Promise<ConsentsView> {
    if (input.type === 'HEALTH_DATA' && user.role !== 'STUDENT') {
      throw new ValidationError([
        { field: 'type', rule: 'role', message: 'Só alunos registram dados de saúde.' },
      ]);
    }
    return this.uow.run(async (tx) => {
      const current = await this.currentVersion(tx, input.type);
      if (input.version !== current) throw new ConsentVersionOutdatedError(current);
      const active = await this.consents.findActive(tx, user.id, input.type);
      if (active?.version !== current) {
        await this.consents.createMany(tx, [
          {
            id: this.ids.next(),
            userId: user.id,
            type: input.type,
            version: current,
            grantedAt: this.clock.now(),
          },
        ]);
      }
      return this.view(tx, user);
    });
  }

  revoke(user: AuthenticatedUser, type: ConsentType): Promise<ConsentsView> {
    if (!REVOCABLE.includes(type)) throw new ConsentNotRevocableError();
    return this.uow.run(async (tx) => {
      await this.consents.revokeActive(tx, { userId: user.id, type, now: this.clock.now() });
      return this.view(tx, user);
    });
  }

  private async currentVersion(tx: TransactionContext, type: ConsentType): Promise<string> {
    return this.settings.getString(
      tx,
      type === 'TERMS_OF_USE' ? 'termsOfUseVersion' : 'privacyPolicyVersion',
    );
  }

  private async view(tx: TransactionContext, user: AuthenticatedUser): Promise<ConsentsView> {
    const termsOfUseVersion = await this.settings.getString(tx, 'termsOfUseVersion');
    const privacyPolicyVersion = await this.settings.getString(tx, 'privacyPolicyVersion');
    const rows = await this.consents.listByUser(tx, user.id);
    const types: ConsentType[] =
      user.role === 'STUDENT'
        ? ['TERMS_OF_USE', 'PRIVACY_POLICY', 'HEALTH_DATA', 'COMMUNICATION']
        : ['TERMS_OF_USE', 'PRIVACY_POLICY', 'COMMUNICATION'];
    const activeOf = (type: ConsentType) =>
      rows.find((row) => row.type === type && row.revokedAt === null) ?? null;
    const currentOf = (type: ConsentType) =>
      type === 'TERMS_OF_USE' ? termsOfUseVersion : privacyPolicyVersion;

    return {
      termsOfUseVersion,
      privacyPolicyVersion,
      pending: REQUIRED.filter((type) => activeOf(type)?.version !== currentOf(type)),
      consents: types.map((type) => {
        const active = activeOf(type);
        return {
          type,
          granted: active !== null,
          version: active?.version ?? null,
          grantedAt: active?.grantedAt.toISOString() ?? null,
        };
      }),
      history: rows.map((row) => ({
        type: row.type,
        version: row.version,
        grantedAt: row.grantedAt.toISOString(),
        revokedAt: row.revokedAt?.toISOString() ?? null,
      })),
    };
  }
}
