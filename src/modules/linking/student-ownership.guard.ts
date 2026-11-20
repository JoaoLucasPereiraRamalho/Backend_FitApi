import { Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { z } from 'zod';
import type { AuthenticatedUser } from '../../shared-kernel/auth/index.js';
import { NotFoundError } from '../../shared-kernel/errors/index.js';
import { LinkingQueries } from './linking.queries.js';

const studentIdParam = z.uuid();

/**
 * Para rotas de treinador com `:studentId` (ex.: @UseGuards(StudentOwnershipGuard) junto de
 * @Roles('TRAINER')): exige vínculo ativo com o aluno, senão 404. O caso de uso continua
 * responsável pela posse dos recursos do aluno que ele ler.
 */
@Injectable()
export class StudentOwnershipGuard implements CanActivate {
  constructor(private readonly linking: LinkingQueries) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context
      .switchToHttp()
      .getRequest<{ user?: AuthenticatedUser; params?: Record<string, string> }>();
    const studentId = studentIdParam.safeParse(request.params?.studentId);
    if (!request.user || !studentId.success) throw new NotFoundError();
    await this.linking.assertTrainerOwnsStudent(request.user.id, studentId.data);
    return true;
  }
}
