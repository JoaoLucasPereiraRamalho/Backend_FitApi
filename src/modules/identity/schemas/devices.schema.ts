import { z } from 'zod';

/** POST /me/devices */
export const registerDeviceSchema = z.object({
  // Token do serviço de push do Expo (ExponentPushToken[...]).
  pushToken: z
    .string()
    .trim()
    .regex(/^Expo(nent)?PushToken\[[^\]]{1,200}\]$/, 'Token de push inválido.'),
  platform: z.enum(['ANDROID', 'IOS']),
  appVersion: z
    .string()
    .trim()
    .regex(/^\d+\.\d+\.\d+$/, 'Versão no formato 1.2.3.'),
});

export type RegisterDeviceInput = z.infer<typeof registerDeviceSchema>;

export const deviceIdSchema = z.uuid();

export const deviceResponse = z.object({
  id: z.uuid(),
  platform: z.enum(['ANDROID', 'IOS']),
  appVersion: z.string(),
  createdAt: z.iso.datetime(),
  lastSeenAt: z.iso.datetime(),
});
