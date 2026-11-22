import type { LocalDate } from '../../../shared-kernel/types/index.js';
import type { MesocycleContent } from '../domain/mesocycle.js';
import type { PrescribedItem } from '../domain/prescribed-item.js';
import type { PrescribedSession } from '../domain/prescribed-session.js';

let sequence = 0;
const nextId = () => `00000000-0000-7000-a000-${String(++sequence).padStart(12, '0')}`;

export const day = (value: string) => value as LocalDate;

export function item(overrides: Partial<PrescribedItem> = {}): PrescribedItem {
  return {
    id: nextId(),
    exerciseId: '00000000-0000-7000-9000-000000000001',
    position: 1,
    sets: 4,
    repsMin: 8,
    repsMax: 12,
    restSeconds: 90,
    cadence: '3010',
    note: null,
    group: null,
    ...overrides,
  };
}

/** Sessão com os itens numerados na ordem da lista. */
export function session(
  name: string,
  items: Partial<PrescribedItem>[] = [{}],
  overrides: Partial<PrescribedSession> = {},
): PrescribedSession {
  return {
    id: nextId(),
    name,
    subtitle: null,
    position: 1,
    items: items.map((extra, index) => item({ position: index + 1, ...extra })),
    ...overrides,
  };
}

/** Ficha com as sessões numeradas na ordem da lista. */
export function content(
  sessions: PrescribedSession[] = [session('Treino A'), session('Treino B')],
  overrides: Partial<MesocycleContent> = {},
): MesocycleContent {
  return {
    name: 'Hipertrofia 8 semanas',
    focus: 'Hipertrofia',
    startsOn: day('2026-11-23'),
    endsOn: day('2027-01-17'),
    sessions: sessions.map((entry, index) => ({ ...entry, position: index + 1 })),
    ...overrides,
  };
}
