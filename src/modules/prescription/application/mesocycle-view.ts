import { Injectable } from '@nestjs/common';
import { ExerciseQueries, type ExerciseCard } from '../../library/index.js';
import type { Mesocycle } from '../domain/mesocycle.js';
import { estimatedMinutes } from '../domain/estimated-time.js';

export interface MesocycleItemView {
  prescribedItemId: string;
  order: number;
  exerciseId: string;
  exercise: Omit<ExerciseCard, 'ownerId' | 'archived'> | null;
  sets: number;
  repsMin: number;
  repsMax: number;
  restSeconds: number;
  cadence: string | null;
  note: string | null;
  group: { key: string; type: 'BISET' | 'SUPERSET' | 'CIRCUIT' } | null;
}

export interface MesocycleSessionView {
  prescribedSessionId: string;
  name: string;
  subtitle: string | null;
  order: number;
  estimatedMinutes: number;
  items: MesocycleItemView[];
}

export interface MesocycleView {
  id: string;
  status: 'DRAFT' | 'ACTIVE' | 'ARCHIVED';
  version: number;
  ownerId: string;
  studentId: string;
  clonedFromId: string | null;
  name: string;
  focus: string | null;
  startsOn: string | null;
  endsOn: string | null;
  createdAt: string;
  updatedAt: string;
  activatedAt: string | null;
  archivedAt: string | null;
  sessions: MesocycleSessionView[];
}

export interface MesocycleSummaryView extends Omit<MesocycleView, 'sessions'> {
  sessionCount: number;
  itemCount: number;
}

const iso = (value: Date | null) => value?.toISOString() ?? null;

/** O resumo do exercício que vai junto de cada item (null se não existe mais). */
export function exerciseSummary(card: ExerciseCard | undefined): MesocycleItemView['exercise'] {
  return card
    ? {
        id: card.id,
        name: card.name,
        thumbnailUrl: card.thumbnailUrl,
        muscleGroup: card.muscleGroup,
        equipment: card.equipment,
      }
    : null;
}

/** Monta a resposta com o resumo de cada exercício, numa consulta só à biblioteca. */
@Injectable()
export class MesocycleViews {
  constructor(private readonly exercises: ExerciseQueries) {}

  async detail(mesocycle: Mesocycle): Promise<MesocycleView> {
    const m = mesocycle.snapshot;
    const cards = await this.exercises.cards(
      m.sessions.flatMap((session) => session.items.map((item) => item.exerciseId)),
    );
    return {
      ...summaryFields(mesocycle),
      sessions: m.sessions.map((session) => ({
        prescribedSessionId: session.id,
        name: session.name,
        subtitle: session.subtitle,
        order: session.position,
        estimatedMinutes: estimatedMinutes(session),
        items: session.items.map((item) => {
          const card = cards.get(item.exerciseId);
          return {
            prescribedItemId: item.id,
            order: item.position,
            exerciseId: item.exerciseId,
            exercise: exerciseSummary(card),
            sets: item.sets,
            repsMin: item.repsMin,
            repsMax: item.repsMax,
            restSeconds: item.restSeconds,
            cadence: item.cadence,
            note: item.note,
            group: item.group,
          };
        }),
      })),
    };
  }

  summary(mesocycle: Mesocycle): MesocycleSummaryView {
    return {
      ...summaryFields(mesocycle),
      sessionCount: mesocycle.snapshot.sessions.length,
      itemCount: mesocycle.itemCount,
    };
  }
}

function summaryFields(mesocycle: Mesocycle): Omit<MesocycleView, 'sessions'> {
  const m = mesocycle.snapshot;
  return {
    id: m.id,
    status: m.status,
    version: m.version,
    ownerId: m.ownerId,
    studentId: m.studentId,
    clonedFromId: m.clonedFromId,
    name: m.name,
    focus: m.focus,
    startsOn: m.startsOn,
    endsOn: m.endsOn,
    createdAt: m.createdAt.toISOString(),
    updatedAt: m.updatedAt.toISOString(),
    activatedAt: iso(m.activatedAt),
    archivedAt: iso(m.archivedAt),
  };
}
