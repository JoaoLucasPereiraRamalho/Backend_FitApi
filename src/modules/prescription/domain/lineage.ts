export interface LineageNode {
  id: string;
  clonedFromId: string | null;
  studentId: string;
  createdAt: Date;
}

/**
 * Versões de uma ficha: as fichas do mesmo aluno ligadas por "clonado de", nos dois sentidos
 * (anteriores e posteriores), da mais antiga para a mais nova. Clone para outro aluno começa
 * uma história nova e não entra.
 */
export function lineageOf<T extends LineageNode>(targetId: string, candidates: T[]): T[] {
  const target = candidates.find((node) => node.id === targetId);
  if (!target) return [];
  const sameStudent = candidates.filter((node) => node.studentId === target.studentId);
  const byId = new Map(sameStudent.map((node) => [node.id, node]));
  const found = new Set<string>([target.id]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const node of sameStudent) {
      const parentKnown = node.clonedFromId !== null && found.has(node.clonedFromId);
      const childKnown =
        found.has(node.id) && node.clonedFromId !== null && byId.has(node.clonedFromId);
      if (parentKnown && !found.has(node.id)) {
        found.add(node.id);
        changed = true;
      }
      if (childKnown && node.clonedFromId && !found.has(node.clonedFromId)) {
        found.add(node.clonedFromId);
        changed = true;
      }
    }
  }
  return sameStudent
    .filter((node) => found.has(node.id))
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : 1));
}
