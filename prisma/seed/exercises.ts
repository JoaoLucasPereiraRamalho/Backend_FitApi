import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';
import { STRENGTH_EXERCISE_KEYS } from './badges.js';
import { EQUIPMENT, MUSCLE_GROUPS } from './catalogs.js';

/** Caminho do arquivo de dados, revisável sem mexer em código. */
export const EXERCISES_DATA_PATH = resolve(
  import.meta.dirname,
  '..',
  'seed-data',
  'exercises.json',
);

const KEY = /^[A-Z][A-Z0-9_]*$/;
const muscleGroupKeys = MUSCLE_GROUPS.map((group) => group.key) as [string, ...string[]];
const equipmentKeys = EQUIPMENT.map((item) => item.key) as [string, ...string[]];

const exerciseSeedSchema = z.strictObject({
  /** Chave estável do exercício base: o seed atualiza por ela, nunca pelo nome. */
  key: z.string().regex(KEY),
  name: z.string().trim().min(2).max(120),
  muscleGroup: z.enum(muscleGroupKeys),
  equipment: z.enum(equipmentKeys),
  instructions: z.array(z.string().trim().min(10).max(500)).min(1).max(6),
  /** RN10: só os exercícios de força do catálogo de badges. */
  badgeKey: z.enum(STRENGTH_EXERCISE_KEYS).optional(),
  videoUrl: z.url({ protocol: /^https$/ }).optional(),
  /** Alternativas da base, por chave, na ordem de preferência. */
  alternatives: z.array(z.string().regex(KEY)).max(10).optional(),
});

export type ExerciseSeed = z.infer<typeof exerciseSeedSchema>;

const duplicates = (values: string[]) => values.filter((value, i) => values.indexOf(value) !== i);

/**
 * Lista validada: formato de cada item, chaves e nomes sem repetição (nome sem diferenciar
 * maiúsculas, como o índice exercises_base_name), cada badgeKey em um exercício só e alternativas
 * que existem na lista e não apontam para o próprio exercício.
 */
export const exerciseSeedListSchema = z.array(exerciseSeedSchema).superRefine((list, ctx) => {
  const problem = (message: string) => ctx.addIssue({ code: 'custom', message });
  for (const key of duplicates(list.map((item) => item.key))) problem(`Chave repetida: ${key}`);
  for (const name of duplicates(list.map((item) => item.name.toLowerCase()))) {
    problem(`Nome repetido: ${name}`);
  }
  for (const badge of duplicates(list.flatMap((item) => item.badgeKey ?? []))) {
    problem(`badgeKey em mais de um exercício: ${badge}`);
  }
  const keys = new Set(list.map((item) => item.key));
  for (const item of list) {
    for (const alternative of item.alternatives ?? []) {
      if (alternative === item.key) problem(`${item.key} é alternativa de si mesmo`);
      else if (!keys.has(alternative))
        problem(`${item.key}: alternativa inexistente ${alternative}`);
    }
  }
});

export function loadExerciseSeed(path = EXERCISES_DATA_PATH): ExerciseSeed[] {
  const raw: unknown = JSON.parse(readFileSync(path, 'utf8'));
  return exerciseSeedListSchema.parse(raw);
}
