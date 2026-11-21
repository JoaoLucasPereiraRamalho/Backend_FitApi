import { z } from 'zod';

// Formato das respostas da biblioteca, para o OpenAPI. A forma real sai do mapper.

export const catalogItemResponse = z.object({
  key: z.string().meta({ description: 'Chave estável, usada nos filtros (ex.: CHEST)' }),
  label: z.string(),
});

export const exerciseSummaryResponse = z.object({
  id: z.uuid(),
  name: z.string(),
  muscleGroup: catalogItemResponse,
  equipment: catalogItemResponse,
  scope: z.enum(['BASE', 'CUSTOM']).meta({ description: 'BASE é somente leitura' }),
});

export const exerciseResponse = exerciseSummaryResponse.extend({
  thumbnailUrl: z.url().nullable(),
  videoUrl: z.url().nullable().meta({ description: 'Link externo (YouTube ou Vimeo)' }),
  mediaUrl: z.url().nullable().meta({ description: 'Mídia enviada, por URL assinada' }),
  mediaType: z.string().nullable(),
  instructions: z.array(z.string()),
  badgeKey: z.string().nullable().meta({ description: 'Só em exercício base (RN10)' }),
  inUse: z.boolean(),
});

export const exerciseDetailResponse = exerciseResponse.extend({
  alternatives: z.array(exerciseSummaryResponse),
});

export const alternativesResponse = z.array(exerciseSummaryResponse);
