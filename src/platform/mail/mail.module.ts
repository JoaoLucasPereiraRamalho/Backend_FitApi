import { Global, Module } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../config/index.js';
import { LogMailer, MAILER } from './mailer.js';
import { ResendMailer } from './resend-mailer.js';

@Global()
@Module({
  providers: [
    {
      provide: MAILER,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) =>
        config.mail.provider === 'resend'
          ? new ResendMailer(config.mail.resendApiKey, config.mail.from)
          : new LogMailer(config.nodeEnv === 'development'),
    },
  ],
  exports: [MAILER],
})
export class MailModule {}
