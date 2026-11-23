import { z } from 'zod';

export const consentTypeSchema = z.enum([
  'TERMS_OF_USE',
  'PRIVACY_POLICY',
  'HEALTH_DATA',
  'COMMUNICATION',
]);
export type ConsentTypeInput = z.infer<typeof consentTypeSchema>;

/** POST /me/consents: aceite da versão que o cliente mostrou. */
export const grantConsentSchema = z.object({
  type: consentTypeSchema,
  version: z.string().min(1).max(40),
});
export type GrantConsentInput = z.infer<typeof grantConsentSchema>;

const timestamp = z.iso.datetime();

export const consentsResponse = z.object({
  termsOfUseVersion: z.string(),
  privacyPolicyVersion: z.string(),
  pending: z
    .array(consentTypeSchema)
    .describe('Termos e política sem aceite na versão vigente: o app bloqueia até aceitar'),
  consents: z.array(
    z.object({
      type: consentTypeSchema,
      granted: z.boolean(),
      version: z.string().nullable(),
      grantedAt: timestamp.nullable(),
    }),
  ),
  history: z.array(
    z.object({
      type: consentTypeSchema,
      version: z.string(),
      grantedAt: timestamp,
      revokedAt: timestamp.nullable(),
    }),
  ),
});
