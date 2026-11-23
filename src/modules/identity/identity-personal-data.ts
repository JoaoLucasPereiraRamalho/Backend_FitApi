import { Injectable } from '@nestjs/common';
import { UnitOfWork } from '../../platform/database/index.js';
import type { PersonalDataSource } from './personal-data.js';

/** Conta, perfil, consentimentos, aparelhos, preferências e sessões; sem hash de senha nem tokens. */
@Injectable()
export class IdentityPersonalData implements PersonalDataSource {
  readonly section = 'conta';

  constructor(private readonly uow: UnitOfWork) {}

  collect(user: { id: string }): Promise<unknown> {
    return this.uow.run(async (tx) => {
      const account = await tx.user.findUnique({
        where: { id: user.id },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          timezone: true,
          loadUnit: true,
          emailVerifiedAt: true,
          createdAt: true,
          updatedAt: true,
          trainerProfile: { select: { cref: true, specialties: true } },
          studentProfile: true,
          notificationPreference: true,
        },
      });
      const [consents, devices, sessions] = await Promise.all([
        tx.consent.findMany({
          where: { userId: user.id },
          orderBy: { grantedAt: 'asc' },
          select: { type: true, version: true, grantedAt: true, revokedAt: true },
        }),
        tx.device.findMany({
          where: { userId: user.id },
          select: { platform: true, appVersion: true, createdAt: true, lastSeenAt: true },
        }),
        tx.loginSession.findMany({
          where: { userId: user.id },
          orderBy: { createdAt: 'asc' },
          select: {
            client: true,
            userAgent: true,
            createdAt: true,
            lastUsedAt: true,
            revokedAt: true,
          },
        }),
      ]);
      return { ...account, consentimentos: consents, aparelhos: devices, sessoes: sessions };
    });
  }
}
