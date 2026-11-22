import { ValidationError } from '../../../shared-kernel/errors/index.js';

export interface FieldIssue {
  field: string;
  rule: string;
  message: string;
}

/** Junta os problemas de uma mutação e lança um único 422 com todos eles. */
export class Issues {
  private readonly list: FieldIssue[] = [];

  add(field: string, rule: string, message: string): void {
    this.list.push({ field, rule, message });
  }

  throwIfAny(message = 'A execução tem campos inválidos.'): void {
    if (this.list.length > 0) throw new ValidationError([...this.list], message);
  }
}
