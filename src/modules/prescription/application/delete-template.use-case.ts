import { Inject, Injectable } from '@nestjs/common';
import { UnitOfWork } from '../../../platform/database/index.js';
import type { AuthenticatedUser } from '../../../shared-kernel/auth/index.js';
import { TEMPLATE_REPOSITORY, type TemplateRepository } from './ports/template.repository.js';
import { assertOwnsTemplate } from './template-access.js';

/** DELETE /templates/:id: as fichas criadas a partir dele não mudam (são independentes). */
@Injectable()
export class DeleteTemplateUseCase {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(TEMPLATE_REPOSITORY) private readonly templates: TemplateRepository,
  ) {}

  async execute(user: AuthenticatedUser, id: string): Promise<void> {
    await this.uow.run(async (tx) => {
      assertOwnsTemplate(user, await this.templates.findById(tx, id));
      await this.templates.delete(tx, id);
    });
  }
}
