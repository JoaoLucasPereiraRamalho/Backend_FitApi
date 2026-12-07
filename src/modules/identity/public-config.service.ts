import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { UnitOfWork } from '../../platform/database/index.js';
import {
  MissingSystemSettingError,
  SystemSettingsRepository,
} from './system-settings.repository.js';

const positiveInt = z.number().int().positive();
const version = z.string().regex(/^\d+\.\d+\.\d+$/);
/** Vazio no banco quer dizer sem link. */
const storedUrl = z.union([z.literal(''), z.url()]);

/**
 * O que GET /config expõe (docs/API.md, seção 3). Só parâmetros que os clientes usam para
 * exibir textos e checar a versão; limites de login e versões dos termos ficam de fora.
 */
export const publicConfigSchema = z.object({
  weeklyGoalDays: positiveInt.max(7),
  validDayMinCompletedSetsPercent: positiveInt.max(100),
  validDayMinDurationMinutes: positiveInt,
  sessionEditWindowHours: positiveInt,
  inviteExpiresInDays: positiveInt,
  minAppVersion: version,
  minAppVersionAndroid: version,
  minAppVersionIos: version,
  appUpdateUrlAndroid: storedUrl,
  appUpdateUrlIos: storedUrl,
  videoMaxDurationSeconds: positiveInt,
  videoMaxBytes: positiveInt,
});

/** Como sai em GET /config: link vazio vira null. */
export const publicConfigResponse = publicConfigSchema.extend({
  appUpdateUrlAndroid: z.url().nullable(),
  appUpdateUrlIos: z.url().nullable(),
});

export type PublicConfig = z.infer<typeof publicConfigResponse>;

const PUBLIC_KEYS = Object.keys(publicConfigSchema.shape);

@Injectable()
export class PublicConfigService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly settings: SystemSettingsRepository,
  ) {}

  /**
   * Os valores são editáveis no banco; por isso passam pelo schema antes de sair. Valor
   * ausente ou de tipo errado vira 500 com a chave no log, em vez de mandar lixo aos clientes.
   */
  async get(): Promise<PublicConfig> {
    const values = await this.uow.run((tx) => this.settings.getValues(tx, PUBLIC_KEYS));
    const parsed = publicConfigSchema.safeParse(values);
    if (!parsed.success) {
      const key = parsed.error.issues[0]?.path.join('.') ?? PUBLIC_KEYS.join(', ');
      throw new MissingSystemSettingError(key);
    }
    return {
      ...parsed.data,
      appUpdateUrlAndroid: parsed.data.appUpdateUrlAndroid || null,
      appUpdateUrlIos: parsed.data.appUpdateUrlIos || null,
    };
  }
}
