import type { Prisma } from '../../generated/prisma/client.js';
import type { FieldCipher } from '../../platform/crypto/index.js';
import { anamnesisContentSchema, type AnamnesisContent } from './schemas/anamnesis.schema.js';

/**
 * Como a versão fica no banco: objetivo e experiência em claro (aparecem no resumo do aluno);
 * saúde, estilo de vida e histórico de treino cifrados num campo só (`protected`), com o id do
 * aluno como contexto autenticado.
 */
export type StoredAnamnesisContent = {
  objective: AnamnesisContent['objective'];
  experience: AnamnesisContent['experience'];
  protected: string;
};

type ProtectedPart = Pick<AnamnesisContent, 'health' | 'lifestyle' | 'previousTraining'>;

export function protectContent(
  content: AnamnesisContent,
  cipher: FieldCipher,
  studentId: string,
): StoredAnamnesisContent {
  const { objective, experience, health, lifestyle, previousTraining } = content;
  const secret: ProtectedPart = { health, lifestyle, previousTraining };
  return { objective, experience, protected: cipher.encrypt(JSON.stringify(secret), studentId) };
}

export function revealContent(
  stored: Prisma.JsonValue,
  cipher: FieldCipher,
  studentId: string,
): AnamnesisContent {
  const record =
    typeof stored === 'object' && stored !== null && !Array.isArray(stored) ? stored : {};
  const secret =
    typeof record.protected === 'string'
      ? (JSON.parse(cipher.decrypt(record.protected, studentId)) as unknown)
      : {};
  return anamnesisContentSchema.parse({
    objective: record.objective,
    experience: record.experience,
    ...(typeof secret === 'object' && secret !== null ? secret : {}),
  });
}
