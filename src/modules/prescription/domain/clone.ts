import type { MesocycleContent } from './mesocycle.js';
import type { PrescribedItem } from './prescribed-item.js';

export interface RemovedItem {
  sessionName: string;
  exerciseId: string;
}

/**
 * Conteúdo da cópia: ids novos para sessões e itens e só os itens com exercício que o dono de
 * destino pode usar. Os que saem são informados; a ordem é renumerada e bloco que ficou com um
 * exercício só deixa de ser bloco.
 */
export function cloneContent(
  source: MesocycleContent,
  options: { newId: () => string; usable: (exerciseId: string) => boolean; name?: string },
): { content: MesocycleContent; removed: RemovedItem[] } {
  const removed: RemovedItem[] = [];
  const sessions = source.sessions.map((session) => {
    const kept = session.items.filter((item) => {
      if (options.usable(item.exerciseId)) return true;
      removed.push({ sessionName: session.name, exerciseId: item.exerciseId });
      return false;
    });
    const items: PrescribedItem[] = kept.map((item, index) => ({
      ...item,
      id: options.newId(),
      position: index + 1,
    }));
    return {
      ...session,
      id: options.newId(),
      items: items.map((item) =>
        item.group && items.filter((other) => other.group?.key === item.group?.key).length < 2
          ? { ...item, group: null }
          : item,
      ),
    };
  });
  return {
    content: { ...source, name: options.name?.trim() || source.name, sessions },
    removed,
  };
}
