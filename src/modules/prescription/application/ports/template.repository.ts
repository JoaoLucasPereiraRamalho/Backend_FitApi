import type { TransactionContext } from '../../../../platform/database/index.js';
import type { Template } from '../../domain/template.js';

export interface TemplateRepository {
  findById(tx: TransactionContext, id: string): Promise<Template | null>;
  /** Modelos do treinador, mais novos primeiro. */
  listForOwner(tx: TransactionContext, ownerId: string): Promise<Template[]>;
  save(tx: TransactionContext, template: Template): Promise<void>;
  delete(tx: TransactionContext, id: string): Promise<void>;
}

export const TEMPLATE_REPOSITORY = Symbol('TEMPLATE_REPOSITORY');
