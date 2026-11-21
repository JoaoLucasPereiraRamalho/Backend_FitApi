import { z } from 'zod';
import { pageQuerySchema } from '../../../shared-kernel/http/index.js';

/** Circunferência em cm, com uma casa decimal (como a coluna). */
const sizeCm = z.number().gt(0).max(300).multipleOf(0.1);

/** POST /me/body-measurements (API.md, seção 3): só measuredAt e weightKg são obrigatórios. */
export const createBodyMeasurementSchema = z.object({
  measuredAt: z.iso.datetime({ offset: true }),
  weightKg: z.number().min(20).max(400).multipleOf(0.01),
  bodyFatPercent: z.number().min(2).max(70).multipleOf(0.1).optional(),
  waistCm: sizeCm.optional(),
  armCm: sizeCm.optional(),
  thighCm: sizeCm.optional(),
});

/** GET /me/body-measurements e /students/:id/body-measurements: período opcional e cursor. */
export const listBodyMeasurementsQuerySchema = pageQuerySchema
  .extend({
    from: z.iso.datetime({ offset: true }).optional(),
    to: z.iso.datetime({ offset: true }).optional(),
  })
  .refine((query) => !query.from || !query.to || query.from <= query.to, {
    message: 'O início do período precisa vir antes do fim.',
    path: ['from'],
  });

/** :measurementId */
export const measurementIdSchema = z.uuid();

export type CreateBodyMeasurementInput = z.infer<typeof createBodyMeasurementSchema>;
export type ListBodyMeasurementsQuery = z.infer<typeof listBodyMeasurementsQuerySchema>;
