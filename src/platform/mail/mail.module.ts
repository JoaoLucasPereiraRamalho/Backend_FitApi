import { Global, Module } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../config/index.js';
import { LogMailer, MAILER } from './mailer.js';

@Global()
@Module({
  providers: [
    {
      provide: MAILER,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) => new LogMailer(config.nodeEnv === 'development'),
    },
  ],
  exports: [MAILER],
})
export class MailModule {}
