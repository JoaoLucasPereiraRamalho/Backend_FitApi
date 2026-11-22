import type { IdGenerator } from '../../../platform/clock-and-ids/index.js';
import type { LocalDate } from '../../../shared-kernel/types/index.js';
import type { MesocycleContent } from '../domain/mesocycle.js';
import type { ItemGroupType } from '../domain/prescribed-item.js';

/** O conteúdo como chega da API, sem ids (cada gravação do rascunho gera ids novos). */
export interface MesocycleInput {
  name: string;
  focus: string | null;
  startsOn: string | null;
  endsOn: string | null;
  sessions: {
    name: string;
    subtitle: string | null;
    order: number;
    items: {
      exerciseId: string;
      order: number;
      sets: number;
      repsMin: number;
      repsMax: number;
      restSeconds: number;
      cadence: string | null;
      note: string | null;
      group: { key: string; type: ItemGroupType } | null;
    }[];
  }[];
}

/** `order` da API vira `position` do domínio; sessões e itens recebem ids novos. */
export function toContent(input: MesocycleInput, ids: IdGenerator): MesocycleContent {
  return {
    name: input.name,
    focus: input.focus?.trim() || null,
    startsOn: input.startsOn as LocalDate | null,
    endsOn: input.endsOn as LocalDate | null,
    sessions: input.sessions.map((session) => ({
      id: ids.next(),
      name: session.name,
      subtitle: session.subtitle?.trim() || null,
      position: session.order,
      items: session.items.map((item) => ({
        id: ids.next(),
        exerciseId: item.exerciseId,
        position: item.order,
        sets: item.sets,
        repsMin: item.repsMin,
        repsMax: item.repsMax,
        restSeconds: item.restSeconds,
        cadence: item.cadence?.trim().toUpperCase() || null,
        note: item.note?.trim() || null,
        group: item.group,
      })),
    })),
  };
}
