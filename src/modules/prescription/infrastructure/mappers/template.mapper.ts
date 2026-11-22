import { z } from 'zod';
import type { Prisma } from '../../../../generated/prisma/client.js';
import { Template, type TemplateStructure } from '../../domain/template.js';

// A estrutura fica em JSON (coluna `structure`), com o mesmo formato do domínio. Ler valida o
// formato para não espalhar dado corrompido pelas respostas.
const structureSchema = z.object({
  focus: z.string().nullable(),
  weeks: z.number().int().nullable(),
  sessions: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      subtitle: z.string().nullable(),
      position: z.number().int(),
      items: z.array(
        z.object({
          id: z.string(),
          exerciseId: z.string(),
          position: z.number().int(),
          sets: z.number().int(),
          repsMin: z.number().int(),
          repsMax: z.number().int(),
          restSeconds: z.number().int(),
          cadence: z.string().nullable(),
          note: z.string().nullable(),
          group: z
            .object({ key: z.string(), type: z.enum(['BISET', 'SUPERSET', 'CIRCUIT']) })
            .nullable(),
        }),
      ),
    }),
  ),
}) satisfies z.ZodType<TemplateStructure>;

export type TemplateRow = Prisma.TemplateGetPayload<object>;

export function toDomain(row: TemplateRow): Template {
  return Template.restore({
    id: row.id,
    ownerId: row.trainerId,
    name: row.name,
    description: row.description,
    structure: structureSchema.parse(row.structure),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  });
}

export function toRow(template: Template): Prisma.TemplateUncheckedCreateInput {
  const t = template.snapshot;
  return {
    id: t.id,
    trainerId: t.ownerId,
    name: t.name,
    description: t.description,
    structure: t.structure as unknown as Prisma.InputJsonValue,
    createdAt: t.createdAt,
    updatedAt: t.updatedAt,
  };
}
