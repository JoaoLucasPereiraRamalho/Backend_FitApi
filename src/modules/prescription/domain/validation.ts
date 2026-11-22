import { ValidationError } from '../../../shared-kernel/errors/index.js';

/** Problema de um campo, no formato de `details` do 422 (`sessions[0].items[1].sets`). */
export interface FieldIssue {
  field: string;
  rule: string;
  message: string;
}

/** Junta os problemas e lança um único erro de validação com todos eles. */
export class Issues {
  private readonly list: FieldIssue[] = [];

  add(field: string, rule: string, message: string): void {
    this.list.push({ field, rule, message });
  }

  get all(): readonly FieldIssue[] {
    return this.list;
  }

  throwIfAny(message = 'A ficha tem campos inválidos.'): void {
    if (this.list.length > 0) throw new ValidationError([...this.list], message);
  }
}
