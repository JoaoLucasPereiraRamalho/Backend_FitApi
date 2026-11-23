import {
  applyDecorators,
  Injectable,
  SetMetadata,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ApiExtension } from '@nestjs/swagger';
import { DomainError } from '../errors/index.js';
import type { Role } from '../types/index.js';
import type { AuthenticatedUser } from './authenticated-user.js';
import { UnauthenticatedError } from './auth.errors.js';
import { IS_PUBLIC } from './decorators.js';

export const REQUIRED_ROLES = Symbol('REQUIRED_ROLES');

/** Só os papéis listados acessam a rota (ex.: @Roles('TRAINER')). Sem o decorador, qualquer logado. */
export const Roles = (...roles: [Role, ...Role[]]) =>
  applyDecorators(SetMetadata(REQUIRED_ROLES, roles), ApiExtension(OPENAPI_ROLES, roles));

/** Papéis exigidos, no OpenAPI; o gerador acrescenta o 403 dessas rotas. */
export const OPENAPI_ROLES = 'x-fittrack-roles';

export class ForbiddenRoleError extends DomainError {
  constructor() {
    super('FORBIDDEN', 'Seu perfil não tem permissão para esta ação.');
  }
}

/**
 * Guarda global, depois da JwtAuthGuard: confere o papel exigido por @Roles. O 403 diz só que
 * o papel não serve; posse de recurso de outro usuário continua sendo 404 no caso de uso.
 */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    // O WebSocket (/v1/ws) autentica na primeira mensagem e tem limite próprio (RealtimeGateway).
    if (context.getType() !== 'http') return true;
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;
    const roles = this.reflector.getAllAndOverride<Role[] | undefined>(REQUIRED_ROLES, targets);
    if (!roles) return true;

    const user = context.switchToHttp().getRequest<{ user?: AuthenticatedUser }>().user;
    if (!user) throw new UnauthenticatedError();
    if (!roles.includes(user.role)) throw new ForbiddenRoleError();
    return true;
  }
}
