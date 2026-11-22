import { Injectable } from '@nestjs/common';
import { ExerciseQueries } from '../../library/index.js';
import { estimatedMinutes } from '../domain/estimated-time.js';
import type { Template } from '../domain/template.js';
import { exerciseSummary, type MesocycleItemView } from './mesocycle-view.js';

export interface TemplateSummaryView {
  id: string;
  name: string;
  description: string | null;
  focus: string | null;
  weeks: number | null;
  sessionCount: number;
  itemCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface TemplateView extends TemplateSummaryView {
  sessions: {
    name: string;
    subtitle: string | null;
    order: number;
    estimatedMinutes: number;
    items: Omit<MesocycleItemView, 'prescribedItemId'>[];
  }[];
}

@Injectable()
export class TemplateViews {
  constructor(private readonly exercises: ExerciseQueries) {}

  summary(template: Template): TemplateSummaryView {
    const t = template.snapshot;
    return {
      id: t.id,
      name: t.name,
      description: t.description,
      focus: t.structure.focus,
      weeks: t.structure.weeks,
      sessionCount: t.structure.sessions.length,
      itemCount: template.itemCount,
      createdAt: t.createdAt.toISOString(),
      updatedAt: t.updatedAt.toISOString(),
    };
  }

  async detail(template: Template): Promise<TemplateView> {
    const { sessions } = template.snapshot.structure;
    const cards = await this.exercises.cards(
      sessions.flatMap((session) => session.items.map((item) => item.exerciseId)),
    );
    return {
      ...this.summary(template),
      sessions: sessions.map((session) => ({
        name: session.name,
        subtitle: session.subtitle,
        order: session.position,
        estimatedMinutes: estimatedMinutes(session),
        items: session.items.map((item) => ({
          order: item.position,
          exerciseId: item.exerciseId,
          exercise: exerciseSummary(cards.get(item.exerciseId)),
          sets: item.sets,
          repsMin: item.repsMin,
          repsMax: item.repsMax,
          restSeconds: item.restSeconds,
          cadence: item.cadence,
          note: item.note,
          group: item.group,
        })),
      })),
    };
  }
}
