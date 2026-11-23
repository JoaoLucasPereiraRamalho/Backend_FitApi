import { Inject, Injectable } from '@nestjs/common';
import {
  CLOCK,
  ID_GENERATOR,
  type Clock,
  type IdGenerator,
} from '../../platform/clock-and-ids/index.js';
import { UnitOfWork } from '../../platform/database/index.js';
import type { AuthenticatedUser } from '../../shared-kernel/auth/index.js';
import { NotFoundError } from '../../shared-kernel/errors/index.js';
import { DevicesRepository } from './devices.repository.js';
import type { RegisterDeviceInput } from './schemas/devices.schema.js';

export interface DeviceView {
  id: string;
  platform: 'ANDROID' | 'IOS';
  appVersion: string;
  createdAt: string;
  lastSeenAt: string;
}

/** Aparelhos que recebem push (RF de notificações). O token nunca vai para o log. */
@Injectable()
export class DevicesService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly devices: DevicesRepository,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(ID_GENERATOR) private readonly ids: IdGenerator,
  ) {}

  /**
   * Registra o token do aparelho. Registrar de novo atualiza versão e último uso; se outra conta
   * entrou no mesmo aparelho, o token passa para ela (a anterior deixa de receber as pushes).
   */
  register(user: AuthenticatedUser, input: RegisterDeviceInput): Promise<DeviceView> {
    const now = this.clock.now();
    return this.uow.run(async (tx) => {
      const existing = await this.devices.findByToken(tx, input.pushToken);
      const device = existing
        ? await this.devices.reassign(tx, existing.id, {
            userId: user.id,
            platform: input.platform,
            appVersion: input.appVersion,
            lastSeenAt: now,
          })
        : await this.devices.create(tx, {
            id: this.ids.next(),
            userId: user.id,
            pushToken: input.pushToken,
            platform: input.platform,
            appVersion: input.appVersion,
            createdAt: now,
            lastSeenAt: now,
          });
      return {
        id: device.id,
        platform: device.platform,
        appVersion: device.appVersion,
        createdAt: device.createdAt.toISOString(),
        lastSeenAt: device.lastSeenAt.toISOString(),
      };
    });
  }

  /** Aparelho de outra conta (ou inexistente) é 404. */
  async remove(user: AuthenticatedUser, deviceId: string): Promise<void> {
    const removed = await this.uow.run((tx) => this.devices.deleteOwned(tx, user.id, deviceId));
    if (!removed) throw new NotFoundError('Aparelho não encontrado.');
  }
}
