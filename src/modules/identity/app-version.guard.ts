import { Inject, Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { CLOCK, type Clock } from '../../platform/clock-and-ids/index.js';
import { IS_PUBLIC } from '../../shared-kernel/auth/index.js';
import { DomainError } from '../../shared-kernel/errors/index.js';
import { PublicConfigService, type PublicConfig } from './public-config.service.js';

export class UpdateRequiredError extends DomainError {
  constructor(minVersion: string, updateUrl: string | null) {
    super('UPDATE_REQUIRED', 'Atualize o app para continuar.', [{ minVersion, updateUrl }]);
  }
}

interface VersionedRequest {
  headers: Record<string, string | string[] | undefined>;
}

/** A versão mínima muda raramente: lida do banco no máximo uma vez por minuto por processo. */
const CACHE_MS = 60_000;
const VERSION = /^(\d+)\.(\d+)\.(\d+)/;

const header = (request: VersionedRequest, name: string) => {
  const value = request.headers[name];
  return Array.isArray(value) ? value[0] : value;
};

function parse(version: string): [number, number, number] | null {
  const match = VERSION.exec(version);
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null;
}

function isBelow(installed: string, minimum: string): boolean {
  const a = parse(installed);
  const b = parse(minimum);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) {
    if (a[i]! !== b[i]!) return a[i]! < b[i]!;
  }
  return false;
}

/**
 * Versão mínima do app (docs/API.md, "Versão mínima do app"): requisição do app (`X-Client:
 * mobile`) com `X-App-Version` abaixo da mínima da plataforma (`X-Platform`) recebe `426
 * UPDATE_REQUIRED`. Rotas públicas (login, cadastro, convite, /config, /health) ficam de fora,
 * para o app conseguir checar a versão e mostrar a tela de atualização. O painel web não manda a
 * versão e não é afetado.
 */
@Injectable()
export class AppVersionGuard implements CanActivate {
  private cached: { config: PublicConfig; until: number } | null = null;

  constructor(
    private readonly reflector: Reflector,
    private readonly config: PublicConfigService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;
    if (
      this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [
        context.getHandler(),
        context.getClass(),
      ])
    ) {
      return true;
    }
    const request = context.switchToHttp().getRequest<VersionedRequest>();
    if (header(request, 'x-client') !== 'mobile') return true;
    const installed = header(request, 'x-app-version');
    if (!installed) return true;

    const config = await this.currentConfig();
    const platform = header(request, 'x-platform')?.toUpperCase();
    const [minimum, updateUrl] =
      platform === 'ANDROID'
        ? [config.minAppVersionAndroid, config.appUpdateUrlAndroid]
        : platform === 'IOS'
          ? [config.minAppVersionIos, config.appUpdateUrlIos]
          : [config.minAppVersion, null];
    if (isBelow(installed, minimum)) throw new UpdateRequiredError(minimum, updateUrl);
    return true;
  }

  private async currentConfig(): Promise<PublicConfig> {
    const now = this.clock.now().getTime();
    if (this.cached && this.cached.until > now) return this.cached.config;
    const config = await this.config.get();
    this.cached = { config, until: now + CACHE_MS };
    return config;
  }
}
