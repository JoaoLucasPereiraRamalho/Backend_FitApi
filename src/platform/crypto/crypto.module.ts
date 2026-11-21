import { Global, Module } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../config/index.js';
import { AesGcmFieldCipher, FIELD_CIPHER } from './field-cipher.js';

@Global()
@Module({
  providers: [
    {
      provide: FIELD_CIPHER,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) =>
        new AesGcmFieldCipher(config.fieldEncryption.keys, config.fieldEncryption.activeKeyId),
    },
  ],
  exports: [FIELD_CIPHER],
})
export class CryptoModule {}
