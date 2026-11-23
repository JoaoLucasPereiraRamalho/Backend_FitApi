import { Inject, Injectable } from '@nestjs/common';
import { UnitOfWork } from '../../platform/database/index.js';
import { OBJECT_STORAGE, type ObjectStorage } from '../../platform/storage/index.js';
import type { PersonalDataSource } from './personal-data.js';

/**
 * Conta, perfil, consentimentos, aparelhos, preferências e sessões; sem hash de senha nem tokens.
 * Na exclusão roda por último: anonimiza a linha do usuário, que fica como registro mínimo de que
 * a conta existiu e foi excluída (com os consentimentos dados).
 */
@Injectable()
export class IdentityPersonalData implements PersonalDataSource {
  readonly section = 'conta';

  constructor(
    private readonly uow: UnitOfWork,
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage,
  ) {}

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

  async erase(user: { id: string; role: 'TRAINER' | 'STUDENT' }, now: Date): Promise<void> {
    const exports = await this.uow.run((tx) =>
      tx.dataExport.findMany({ where: { userId: user.id, fileKey: { not: null } } }),
    );
    for (const file of exports) await this.storage.delete(file.fileKey!);
    await this.uow.run(async (tx) => {
      await tx.dataExport.deleteMany({ where: { userId: user.id } });
      await tx.device.deleteMany({ where: { userId: user.id } });
      // Os refresh tokens caem junto com as sessões (cascata).
      await tx.loginSession.deleteMany({ where: { userId: user.id } });
      await tx.userToken.deleteMany({ where: { userId: user.id } });
      await tx.notificationPreference.deleteMany({ where: { userId: user.id } });
      await tx.studentProfile.updateMany({
        where: { userId: user.id },
        data: { birthDate: null, heightCm: null, goal: null, level: null },
      });
      await tx.trainerProfile.updateMany({
        where: { userId: user.id },
        data: { cref: 'removido', specialties: [] },
      });
      await tx.user.update({
        where: { id: user.id },
        data: {
          name: 'Conta excluída',
          email: `excluida-${user.id}@excluida.invalid`,
          passwordHash: null,
          deletedAt: now,
          updatedAt: now,
        },
      });
    });
  }
}
