import { z } from 'zod';

/** POST /templates: a estrutura vem de uma ficha do treinador. */
export const createTemplateSchema = z.object({
  name: z.string().max(500),
  description: z.string().max(2000).nullable().default(null),
  fromMesocycleId: z.uuid(),
});

/** POST /templates/:id/instantiate */
export const instantiateTemplateSchema = z.object({
  studentId: z.uuid(),
  name: z.string().trim().min(1).max(120).optional(),
});

/** :templateId */
export const templateIdSchema = z.uuid();

export type CreateTemplateBody = z.infer<typeof createTemplateSchema>;
export type InstantiateTemplateBody = z.infer<typeof instantiateTemplateSchema>;
