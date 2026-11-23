import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../platform/clock-and-ids/index.js';
import { UnitOfWork } from '../../platform/database/index.js';
import type { AuthenticatedUser } from '../../shared-kernel/auth/index.js';
import { NotFoundError } from '../../shared-kernel/errors/index.js';
import { toProfileView, type ProfileView } from './identity.mapper.js';
import { PROFILE_CONTEXT, type ProfileContext } from './profile-context.js';
import type { UpdateProfileInput } from './schemas/profile.schema.js';
import { UsersRepository } from './users.repository.js';

/** GET e PATCH /me: a conta, o perfil do papel e o estado do vínculo. */
@Injectable()
export class ProfileService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly users: UsersRepository,
    @Inject(PROFILE_CONTEXT) private readonly context: ProfileContext,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async get(user: AuthenticatedUser): Promise<ProfileView> {
    const account = await this.uow.run((tx) => this.users.findWithProfiles(tx, user.id));
    if (!account) throw new NotFoundError('Conta não encontrada.');
    const [trainerId, unread] = await Promise.all([
      account.role === 'STUDENT' ? this.context.activeTrainerOf(account.id) : null,
      this.context.unreadNotifications(account.id),
    ]);
    const trainer = trainerId
      ? await this.uow.run((tx) => this.users.findTrainerCard(tx, trainerId))
      : null;
    return toProfileView(account, trainer, unread);
  }

  async update(user: AuthenticatedUser, input: UpdateProfileInput): Promise<ProfileView> {
    if (Object.values(input).some((value) => value !== undefined)) {
      const now = this.clock.now();
      await this.uow.run(async (tx) => {
        if (!(await this.users.findWithProfiles(tx, user.id))) {
          throw new NotFoundError('Conta não encontrada.');
        }
        await this.users.updateProfile(tx, user.id, input, now);
      });
    }
    return this.get(user);
  }
}
