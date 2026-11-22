import { NotFoundError } from '../../../shared-kernel/errors/index.js';
import type { AuthenticatedUser } from '../../../shared-kernel/auth/index.js';
import type { Template } from '../domain/template.js';

/** O template é só do treinador que o criou; de outro é 404, nunca 403. */
export function assertOwnsTemplate(user: AuthenticatedUser, template: Template | null): Template {
  if (!template || template.snapshot.ownerId !== user.id) throw new NotFoundError();
  return template;
}
