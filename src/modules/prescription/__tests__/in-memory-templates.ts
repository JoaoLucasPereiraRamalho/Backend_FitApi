import type { TransactionContext } from '../../../platform/database/index.js';
import type { TemplateRepository } from '../application/ports/template.repository.js';
import { Template, type TemplateProps } from '../domain/template.js';

export class InMemoryTemplates implements TemplateRepository {
  rows = new Map<string, TemplateProps>();

  findById(_tx: TransactionContext, id: string): Promise<Template | null> {
    const row = this.rows.get(id);
    return Promise.resolve(row ? Template.restore(structuredClone(row)) : null);
  }

  listForOwner(_tx: TransactionContext, ownerId: string): Promise<Template[]> {
    return Promise.resolve(
      [...this.rows.values()]
        .filter((row) => row.ownerId === ownerId)
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : -1))
        .map((row) => Template.restore(structuredClone(row))),
    );
  }

  save(_tx: TransactionContext, template: Template): Promise<void> {
    this.rows.set(template.id, structuredClone({ ...template.snapshot }));
    return Promise.resolve();
  }

  delete(_tx: TransactionContext, id: string): Promise<void> {
    this.rows.delete(id);
    return Promise.resolve();
  }
}
