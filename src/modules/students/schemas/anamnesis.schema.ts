import { z } from 'zod';

const shortText = z.string().trim().min(1).max(200);
const textList = z.array(shortText).max(30).default([]);

/**
 * Conteúdo da anamnese (API.md, seção 4, e campos da ERS: lesões, condições, medicamentos,
 * histórico de treino, restrições). Tudo opcional por dentro: o aluno pode salvar aos poucos.
 */
export const anamnesisContentSchema = z.object({
  objective: z
    .object({
      goal: z.string().trim().max(200).nullable().default(null),
      desiredFrequencyPerWeek: z.number().int().min(1).max(7).nullable().default(null),
    })
    .default({ goal: null, desiredFrequencyPerWeek: null }),
  experience: z
    .object({
      level: z.enum(['BEGINNER', 'INTERMEDIATE', 'ADVANCED']).nullable().default(null),
      yearsTraining: z.number().min(0).max(80).nullable().default(null),
    })
    .default({ level: null, yearsTraining: null }),
  health: z
    .object({
      conditions: textList,
      injuries: textList,
      surgeries: textList,
      medications: textList,
      familyHistory: textList,
      restrictions: textList,
      currentPains: z
        .array(
          z.object({
            area: shortText,
            description: z.string().trim().max(500).default(''),
            severity: z.number().int().min(0).max(10),
          }),
        )
        .max(20)
        .default([]),
    })
    .default({
      conditions: [],
      injuries: [],
      surgeries: [],
      medications: [],
      familyHistory: [],
      restrictions: [],
      currentPains: [],
    }),
  lifestyle: z
    .object({
      routine: z.string().trim().max(500).nullable().default(null),
      sleepHours: z.number().min(0).max(24).nullable().default(null),
      waterLitersPerDay: z.number().min(0).max(15).nullable().default(null),
      supplements: textList,
    })
    .default({ routine: null, sleepHours: null, waterLitersPerDay: null, supplements: [] }),
  previousTraining: z.string().trim().max(2000).nullable().default(null),
});

/** PUT /me/anamnesis: o conteúdo e, na primeira vez, o aceite específico de dados de saúde. */
export const saveAnamnesisSchema = anamnesisContentSchema.extend({
  acceptedHealthDataTerms: z.boolean().optional(),
});

export type AnamnesisContent = z.infer<typeof anamnesisContentSchema>;
export type SaveAnamnesisInput = z.infer<typeof saveAnamnesisSchema>;
