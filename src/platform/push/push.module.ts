import { Global, Module } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../config/index.js';
import { ExpoPushProvider } from './expo-push-provider.js';
import { LogPushProvider } from './log-push-provider.js';
import { PUSH_PROVIDER } from './push-provider.js';

@Global()
@Module({
  providers: [
    {
      provide: PUSH_PROVIDER,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) =>
        config.push.provider === 'expo'
          ? new ExpoPushProvider(config.push.expoAccessToken)
          : new LogPushProvider(),
    },
  ],
  exports: [PUSH_PROVIDER],
})
export class PushModule {}
