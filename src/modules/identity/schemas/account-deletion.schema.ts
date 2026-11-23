import { z } from 'zod';

/** DELETE /me: a senha confirma que é o titular quem pede. */
export const deleteAccountSchema = z.object({ password: z.string().min(1).max(128) });
export type DeleteAccountInput = z.infer<typeof deleteAccountSchema>;

export const accountDeletionResponse = z
  .object({
    requestedAt: z.iso.datetime(),
    scheduledFor: z.iso
      .datetime()
      .describe('Quando os dados são apagados; até lá, entrar e cancelar desfaz o pedido'),
  })
  .nullable();
