import { PRESCRIPTION_LIMITS as L } from './limits.js';
import { checkGroups, checkItem, type PrescribedItem } from './prescribed-item.js';
import type { Issues } from './validation.js';

export interface PrescribedSession {
  id: string;
  /** Treino A, Treino B... */
  name: string;
  subtitle: string | null;
  /** Ordem na rotação, de 1 a n, sem buracos. */
  position: number;
  items: PrescribedItem[];
}

/** Posições 1..n na ordem da lista: sem repetir e sem buracos. */
export function checkPositions(
  entries: { position: number }[],
  field: (index: number) => string,
  issues: Issues,
): void {
  entries.forEach((entry, index) => {
    if (entry.position !== index + 1) {
      issues.add(
        field(index),
        'order',
        `A ordem deveria ser ${index + 1} (sem repetir nem pular).`,
      );
    }
  });
}

export function checkSession(session: PrescribedSession, path: string, issues: Issues): void {
  const name = session.name.trim();
  if (name === '') issues.add(`${path}.name`, 'required', 'Dê um nome à sessão (ex.: Treino A).');
  else if (name.length > L.sessionNameMaxLength) {
    issues.add(`${path}.name`, 'max', `Nome com até ${L.sessionNameMaxLength} caracteres.`);
  }
  if (session.subtitle !== null && session.subtitle.length > L.sessionSubtitleMaxLength) {
    issues.add(
      `${path}.subtitle`,
      'max',
      `Subtítulo com até ${L.sessionSubtitleMaxLength} caracteres.`,
    );
  }
  if (session.items.length > L.maxItemsPerSession) {
    issues.add(`${path}.items`, 'max', `No máximo ${L.maxItemsPerSession} exercícios por sessão.`);
  }
  checkPositions(session.items, (index) => `${path}.items[${index}].order`, issues);
  session.items.forEach((item, index) => checkItem(item, `${path}.items[${index}]`, issues));
  checkGroups(session.items, path, issues);
}
