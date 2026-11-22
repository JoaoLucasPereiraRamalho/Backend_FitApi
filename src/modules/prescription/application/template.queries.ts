import { Inject, Injectable } from '@nestjs/common';
import { UnitOfWork } from '../../../platform/database/index.js';
import type { AuthenticatedUser } from '../../../shared-kernel/auth/index.js';
import { TEMPLATE_REPOSITORY, type TemplateRepository } from './ports/template.repository.js';
import { assertOwnsTemplate } from './template-access.js';
import { TemplateViews, type TemplateSummaryView, type TemplateView } from './template-view.js';

/** GET /templates e GET /templates/:id, sempre do próprio treinador. */
@Injectable()
export class TemplateQueries {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(TEMPLATE_REPOSITORY) private readonly templates: TemplateRepository,
    private readonly views: TemplateViews,
  ) {}

  async list(user: AuthenticatedUser): Promise<TemplateSummaryView[]> {
    const templates = await this.uow.run((tx) => this.templates.listForOwner(tx, user.id));
    return templates.map((template) => this.views.summary(template));
  }

  async detail(user: AuthenticatedUser, id: string): Promise<TemplateView> {
    const template = assertOwnsTemplate(
      user,
      await this.uow.run((tx) => this.templates.findById(tx, id)),
    );
    return this.views.detail(template);
  }
}
