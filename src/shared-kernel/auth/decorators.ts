import {
  applyDecorators,
  createParamDecorator,
  SetMetadata,
  type ExecutionContext,
} from '@nestjs/common';
import { ApiExtension } from '@nestjs/swagger';
import type { AuthenticatedUser } from './authenticated-user.js';
import { UnauthenticatedError } from './auth.errors.js';

export const IS_PUBLIC = Symbol('IS_PUBLIC');

/** Rota sem autenticação. Todas as outras exigem access token (a guarda é global). */
export const Public = () =>
  applyDecorators(SetMetadata(IS_PUBLIC, true), ApiExtension(OPENAPI_PUBLIC, true));

/** Marca no OpenAPI; o gerador tira a exigência de token dessas rotas. */
export const OPENAPI_PUBLIC = 'x-fittrack-public';

/** Usuário autenticado da requisição; só faz sentido em rota protegida. */
export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthenticatedUser => {
    const user = context.switchToHttp().getRequest<{ user?: AuthenticatedUser }>().user;
    if (!user) throw new UnauthenticatedError();
    return user;
  },
);
