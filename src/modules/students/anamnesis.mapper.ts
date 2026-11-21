import type { UserSummary } from '../identity/index.js';
import type { AnamnesisContent } from './schemas/anamnesis.schema.js';

export interface AnamnesisResponse extends AnamnesisContent {
  version: number;
  updatedAt: string;
  updatedBy: UserSummary;
  painAlerts: string[];
}

/** "Ombro direito: dor leve ao supino" — o destaque no topo da aba e no construtor de fichas. */
export function painAlerts(content: AnamnesisContent): string[] {
  return content.health.currentPains.map((pain) =>
    pain.description ? `${pain.area}: ${pain.description}` : pain.area,
  );
}

export function toAnamnesisResponse(
  content: AnamnesisContent,
  version: { number: number; createdAt: Date },
  author: UserSummary,
): AnamnesisResponse {
  return {
    ...content,
    version: version.number,
    updatedAt: version.createdAt.toISOString(),
    updatedBy: author,
    painAlerts: painAlerts(content),
  };
}
