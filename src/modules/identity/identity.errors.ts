import { DomainError } from '../../shared-kernel/errors/index.js';

export class EmailAlreadyExistsError extends DomainError {
  constructor() {
    super('EMAIL_ALREADY_EXISTS', 'Já existe uma conta com este e-mail.');
  }
}
