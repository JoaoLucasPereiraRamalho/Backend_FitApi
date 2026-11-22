import { CADENCE_PATTERN, PRESCRIPTION_LIMITS as L } from './limits.js';
import type { Issues } from './validation.js';

export type ItemGroupType = 'BISET' | 'SUPERSET' | 'CIRCUIT';

export interface ItemGroup {
  /** Liga itens consecutivos do mesmo bloco (bi-set, super-set, circuito). */
  key: string;
  type: ItemGroupType;
}

export interface PrescribedItem {
  id: string;
  exerciseId: string;
  /** Posição na sessão, de 1 a n, sem buracos. */
  position: number;
  sets: number;
  repsMin: number;
  repsMax: number;
  restSeconds: number;
  cadence: string | null;
  note: string | null;
  group: ItemGroup | null;
}

/** Séries, faixa de repetições, descanso, cadência e observação (RF-W05). */
export function checkItem(item: PrescribedItem, path: string, issues: Issues): void {
  const between = (value: number, min: number, max: number) =>
    Number.isInteger(value) && value >= min && value <= max;
  if (!between(item.sets, L.minSets, L.maxSets)) {
    issues.add(`${path}.sets`, 'range', `Use de ${L.minSets} a ${L.maxSets} séries.`);
  }
  if (!between(item.repsMin, L.minReps, L.maxReps)) {
    issues.add(`${path}.repsMin`, 'range', `Use de ${L.minReps} a ${L.maxReps} repetições.`);
  }
  if (!between(item.repsMax, L.minReps, L.maxReps)) {
    issues.add(`${path}.repsMax`, 'range', `Use de ${L.minReps} a ${L.maxReps} repetições.`);
  } else if (item.repsMin > item.repsMax) {
    issues.add(
      `${path}.repsMax`,
      'reps',
      'O máximo de repetições não pode ser menor que o mínimo.',
    );
  }
  if (!between(item.restSeconds, L.minRestSeconds, L.maxRestSeconds)) {
    issues.add(
      `${path}.restSeconds`,
      'range',
      `Use de ${L.minRestSeconds} a ${L.maxRestSeconds} segundos.`,
    );
  }
  if (item.cadence !== null && !CADENCE_PATTERN.test(item.cadence)) {
    issues.add(`${path}.cadence`, 'cadence', 'Cadência com 4 dígitos de 0 a 9 ou X (ex.: 3010).');
  }
  if (item.note !== null && item.note.length > L.noteMaxLength) {
    issues.add(`${path}.note`, 'max', `Observação com até ${L.noteMaxLength} caracteres.`);
  }
}

/**
 * Agrupamentos: itens de um bloco são consecutivos, do mesmo tipo e com pelo menos dois
 * exercícios (um bloco de um item só não é bi-set).
 */
export function checkGroups(items: PrescribedItem[], path: string, issues: Issues): void {
  const seen = new Map<string, { type: ItemGroupType; last: number; count: number }>();
  items.forEach((item, index) => {
    if (!item.group) return;
    const current = seen.get(item.group.key);
    if (current && current.last !== index - 1) {
      issues.add(
        `${path}.items[${index}].group`,
        'consecutive',
        'Itens do mesmo bloco precisam ficar juntos.',
      );
    }
    if (current && current.type !== item.group.type) {
      issues.add(`${path}.items[${index}].group`, 'type', 'Um bloco tem um tipo só.');
    }
    seen.set(item.group.key, {
      type: current?.type ?? item.group.type,
      last: index,
      count: (current?.count ?? 0) + 1,
    });
  });
  for (const [key, group] of seen) {
    if (group.count < 2) {
      issues.add(
        `${path}.items[${group.last}].group`,
        'size',
        `O bloco ${key} precisa de ao menos dois exercícios.`,
      );
    }
  }
}
