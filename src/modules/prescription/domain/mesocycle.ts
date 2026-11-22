import type { LocalDate } from '../../../shared-kernel/types/index.js';
import {
  InvalidMesocycleTransitionError,
  MesocycleNotEditableError,
  VersionConflictError,
} from './errors.js';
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
  /** Controle otimista de edição do rascunho. */
  version: number;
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

/**
 * Ficha (mesociclo) e a máquina de estados DRAFT → ACTIVE → ARCHIVED:
 * - só DRAFT é editado e excluído;
 * - DRAFT ativa (se estiver completo); ativar de novo um ACTIVE não muda nada;
 * - ACTIVE arquiva (ao ser substituído ou encerrado); arquivar de novo não muda nada;
 * - DRAFT que nunca ativou não vai direto a ARCHIVED, e nada volta a DRAFT nem sai de ARCHIVED.
 * "Um ativo por aluno" é decidido no caso de uso (`planActivation`) e garantido no banco pelo
 * índice parcial mesocycles_one_active_per_student.
 */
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
      version: 1,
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

  get isActive(): boolean {
    return this.props.status === 'ACTIVE';
  }

  /**
   * Troca o conteúdo de um rascunho (PUT); valida a estrutura de novo. Com `expectedVersion`,
   * recusa a edição feita sobre uma versão antiga (outra aba salvou antes).
   */
  edit(content: MesocycleContent, now: Date, expectedVersion?: number): void {
    if (this.props.status !== 'DRAFT') throw new MesocycleNotEditableError(this.props.status);
    if (expectedVersion !== undefined && expectedVersion !== this.props.version) {
      throw new VersionConflictError(this.props.version);
    }
    const issues = new Issues();
    checkContent(content, issues);
    issues.throwIfAny();
    this.props = {
      ...this.props,
      ...content,
      name: content.name.trim(),
      updatedAt: now,
      version: this.props.version + 1,
    };
  }

  /**
   * Publica para o aluno. Devolve `false` quando já estava ativa (idempotente). `today` é a data
   * local do aluno, usada como início quando a ficha não tem data de início.
   */
  activate(now: Date, today: LocalDate): boolean {
    if (this.props.status === 'ACTIVE') return false;
    if (this.props.status === 'ARCHIVED') {
      throw new InvalidMesocycleTransitionError('ARCHIVED', 'ACTIVE');
    }
    const issues = new Issues();
    checkContent(this.props, issues);
    checkReadyToActivate(this.props, issues);
    issues.throwIfAny('A ficha ainda não pode ser ativada.');
    this.props = {
      ...this.props,
      status: 'ACTIVE',
      startsOn: this.props.startsOn ?? today,
      activatedAt: now,
      updatedAt: now,
    };
    return true;
  }

  /** Encerra uma ficha ativa. Devolve `false` quando já estava arquivada (idempotente). */
  archive(now: Date): boolean {
    if (this.props.status === 'ARCHIVED') return false;
    if (this.props.status === 'DRAFT')
      throw new InvalidMesocycleTransitionError('DRAFT', 'ARCHIVED');
    this.props = { ...this.props, status: 'ARCHIVED', archivedAt: now, updatedAt: now };
    return true;
  }

  /** Só rascunho pode ser excluído; o resto é histórico do aluno. */
  assertDeletable(): void {
    if (this.props.status !== 'DRAFT') {
      throw new InvalidMesocycleTransitionError(this.props.status, 'DELETED');
    }
  }
}

/**
 * O que ativar `target` faz: a ficha ativa atual do aluno (se houver outra) é arquivada no mesmo
 * passo. Garante um ativo por aluno sem depender de quem chama lembrar a ordem.
 */
export function planActivation(
  target: Mesocycle,
  currentActive: Mesocycle | null,
): { toArchive: Mesocycle | null } {
  if (currentActive && currentActive.snapshot.studentId !== target.snapshot.studentId) {
    throw new Error('A ficha ativa informada é de outro aluno.');
  }
  return { toArchive: currentActive && currentActive.id !== target.id ? currentActive : null };
}
