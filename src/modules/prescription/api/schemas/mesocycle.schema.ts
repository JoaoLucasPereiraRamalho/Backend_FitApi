import { z } from 'zod';

// Formato do corpo (docs/API.md, seção 5). Aqui só tipos e tamanhos de transporte; as regras da
// ficha (séries 1 a 20, faixa de repetições, cadência, blocos, ordem) são do domínio e voltam
// como 422 com o mesmo formato de campo (`sessions[0].items[1].sets`).

const localDate = z.iso.date();
const text = (max: number) => z.string().max(max);

const itemSchema = z.object({
  exerciseId: z.uuid(),
  order: z.number().int(),
  sets: z.number().int(),
  repsMin: z.number().int(),
  repsMax: z.number().int(),
  restSeconds: z.number().int().default(60),
  cadence: z.string().max(10).nullable().default(null),
  note: text(1000).nullable().default(null),
  group: z
    .object({
      key: z.string().min(1).max(20),
      type: z.enum(['BISET', 'SUPERSET', 'CIRCUIT']),
    })
    .nullable()
    .default(null),
});

const sessionSchema = z.object({
  name: text(200),
  subtitle: text(500).nullable().default(null),
  order: z.number().int(),
  items: z.array(itemSchema).max(100).default([]),
});

const contentFields = {
  name: text(500),
  focus: text(500).nullable().default(null),
  startsOn: localDate.nullable().default(null),
  endsOn: localDate.nullable().default(null),
  sessions: z.array(sessionSchema).max(20).default([]),
};

/** POST /mesocycles: sem `studentId`, a ficha é do próprio aluno autônomo. */
export const createMesocycleSchema = z.object({
  studentId: z.uuid().optional(),
  ...contentFields,
});

/** PUT /mesocycles/:id: o conteúdo inteiro e a versão lida (controle otimista). */
export const updateMesocycleSchema = z.object({
  ...contentFields,
  version: z.number().int().min(1),
});

/** GET /mesocycles */
export const listMesocyclesQuerySchema = z.object({
  studentId: z.uuid().optional(),
  status: z.enum(['DRAFT', 'ACTIVE', 'ARCHIVED']).optional(),
});

/** :mesocycleId */
export const mesocycleIdSchema = z.uuid();

export type MesocycleBody = z.infer<typeof createMesocycleSchema>;
export type UpdateMesocycleBody = z.infer<typeof updateMesocycleSchema>;
export type ListMesocyclesQuery = z.infer<typeof listMesocyclesQuerySchema>;

/** POST /mesocycles/:id/clone: sem `studentId`, para o mesmo aluno (nova versão). */
export const cloneMesocycleSchema = z
  .object({
    studentId: z.uuid().optional(),
    name: z.string().trim().min(1).max(120).optional(),
  })
  .default({});

export type CloneMesocycleBody = z.infer<typeof cloneMesocycleSchema>;
