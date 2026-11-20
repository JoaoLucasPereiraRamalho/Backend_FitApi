import { createParamDecorator, SetMetadata, type ExecutionContext } from '@nestjs/common';
import type { AuthenticatedUser } from './authenticated-user.js';
import { UnauthenticatedError } from './auth.errors.js';

export const IS_PUBLIC = Symbol('IS_PUBLIC');

/** Rota sem autenticação. Todas as outras exigem access token (a guarda é global). */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/** Usuário autenticado da requisição; só faz sentido em rota protegida. */
export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthenticatedUser => {
    const user = context.switchToHttp().getRequest<{ user?: AuthenticatedUser }>().user;
    if (!user) throw new UnauthenticatedError();
    return user;
  },
);
