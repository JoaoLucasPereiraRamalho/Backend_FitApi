import { Global, Module, type DynamicModule } from '@nestjs/common';
import { APP_CONFIG, loadConfig, type AppConfig } from './app-config.js';

@Global()
@Module({})
export class ConfigModule {
  /**
   * Lê e valida as variáveis uma única vez. `role` força o papel do processo (api ou worker).
   * O .env é carregado pelos main.*.ts, antes de qualquer módulo.
   */
  static forRoot(role: AppConfig['processRole']): DynamicModule {
    const config = processConfig(role);
    return {
      module: ConfigModule,
      providers: [{ provide: APP_CONFIG, useValue: config }],
      exports: [APP_CONFIG],
    };
  }
}

/** Configuração do processo atual; os main.*.ts usam antes de o contêiner existir. */
export function processConfig(role: AppConfig['processRole']): AppConfig {
  return { ...loadConfig(process.env), processRole: role };
}
