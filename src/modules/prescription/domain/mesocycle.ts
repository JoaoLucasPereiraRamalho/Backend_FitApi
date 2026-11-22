import type { LocalDate } from '../../../shared-kernel/types/index.js';
import { PRESCRIPTION_LIMITS as L } from './limits.js';
import { checkPositions, checkSession, type PrescribedSession } from './prescribed-session.js';
import { Issues } from './validation.js';

export type MesocycleStatus = 'DRAFT' | 'ACTIVE' | 'ARCHIVED';

/** Conteúdo editável da ficha (o corpo de POST e PUT /mesocycles). */
export interface MesocycleContent {
  name: string;
  focus: string | null;
  startsOn: LocalDate | null;
  endsOn: LocalDate | null;
  sessions: PrescribedSession[];
}

export interface MesocycleProps extends MesocycleContent {
  id: string;
  /** Treinador que prescreveu ou o próprio aluno autônomo (RN04). */
  ownerId: string;
  studentId: string;
  clonedFromId: string | null;
  status: MesocycleStatus;
  createdAt: Date;
  updatedAt: Date;
  activatedAt: Date | null;
  archivedAt: Date | null;
}

const DAY_MS = 86_400_000;

/** Dias entre duas datas locais (AAAA-MM-DD), sem passar por fuso. */
export function daysBetween(from: LocalDate, to: LocalDate): number {
  return (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS;
}

/**
 * Invariantes de estrutura, que valem até para rascunho: nome, foco, período, quantidade e
 * ordem das sessões e cada item. Rascunho pode estar incompleto (sessão vazia); a ativação
 * exige mais (`checkReadyToActivate`).
 */
export function checkContent(content: MesocycleContent, issues: Issues): void {
  const name = content.name.trim();
  if (name === '') issues.add('name', 'required', 'Dê um nome à ficha.');
  else if (name.length > L.nameMaxLength)
    issues.add('name', 'max', `Nome com até ${L.nameMaxLength} caracteres.`);
  if (content.focus !== null && content.focus.length > L.focusMaxLength) {
    issues.add('focus', 'max', `Objetivo com até ${L.focusMaxLength} caracteres.`);
  }
  if (content.startsOn && content.endsOn) {
    const days = daysBetween(content.startsOn, content.endsOn);
    if (days < 0) issues.add('endsOn', 'period', 'O fim precisa ser depois do início.');
    else {
      const weeks = Math.ceil((days + 1) / 7);
      if (weeks < L.minWeeks || weeks > L.maxWeeks) {
        issues.add('endsOn', 'weeks', `A ficha dura de ${L.minWeeks} a ${L.maxWeeks} semanas.`);
      }
    }
  }
  if (content.sessions.length > L.maxSessions) {
    issues.add('sessions', 'max', `No máximo ${L.maxSessions} sessões (uma por dia da semana).`);
  }
  checkPositions(content.sessions, (index) => `sessions[${index}].order`, issues);
  content.sessions.forEach((session, index) => checkSession(session, `sessions[${index}]`, issues));
}

/** Ativar exige ficha completa: ao menos uma sessão e nenhuma sessão vazia (RF-W05). */
export function checkReadyToActivate(content: MesocycleContent, issues: Issues): void {
  if (content.sessions.length === 0) {
    issues.add('sessions', 'required', 'Adicione ao menos uma sessão antes de ativar.');
  }
  content.sessions.forEach((session, index) => {
    if (session.items.length === 0) {
      issues.add(
        `sessions[${index}].items`,
        'required',
        'Toda sessão precisa de ao menos um exercício.',
      );
    }
  });
}

/** Ficha (mesociclo). As transições de estado entram em `mesocycle-status.ts`. */
export class Mesocycle {
  private constructor(private props: MesocycleProps) {}

  /** Reconstrói sem validar de novo (dado que já estava gravado). */
  static restore(props: MesocycleProps): Mesocycle {
    return new Mesocycle(props);
  }

  /** Rascunho novo; valida a estrutura (422 com todos os problemas). */
  static draft(input: {
    id: string;
    ownerId: string;
    studentId: string;
    clonedFromId?: string | null;
    content: MesocycleContent;
    now: Date;
  }): Mesocycle {
    const issues = new Issues();
    checkContent(input.content, issues);
    issues.throwIfAny();
    return new Mesocycle({
      ...input.content,
      name: input.content.name.trim(),
      id: input.id,
      ownerId: input.ownerId,
      studentId: input.studentId,
      clonedFromId: input.clonedFromId ?? null,
      status: 'DRAFT',
      createdAt: input.now,
      updatedAt: input.now,
      activatedAt: null,
      archivedAt: null,
    });
  }

  get id(): string {
    return this.props.id;
  }

  get status(): MesocycleStatus {
    return this.props.status;
  }

  get snapshot(): Readonly<MesocycleProps> {
    return this.props;
  }

  /** Total de exercícios da ficha (para resumos). */
  get itemCount(): number {
    return this.props.sessions.reduce((total, session) => total + session.items.length, 0);
  }

  protected set(changes: Partial<MesocycleProps>): void {
    this.props = { ...this.props, ...changes };
  }
}
