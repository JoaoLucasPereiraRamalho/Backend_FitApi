import { PRESCRIPTION_LIMITS as L } from './limits.js';
import { daysBetween, type MesocycleContent } from './mesocycle.js';
import type { PrescribedSession } from './prescribed-session.js';
import { Issues } from './validation.js';

/**
 * A estrutura reaproveitável da ficha: sessões e itens, objetivo e duração. Não guarda nada do
 * aluno (datas, histórico, de quem veio a ficha).
 */
export interface TemplateStructure {
  focus: string | null;
  weeks: number | null;
  sessions: PrescribedSession[];
}

export interface TemplateProps {
  id: string;
  /** Treinador dono do modelo. */
  ownerId: string;
  name: string;
  description: string | null;
  structure: TemplateStructure;
  createdAt: Date;
  updatedAt: Date;
}

export const TEMPLATE_DESCRIPTION_MAX_LENGTH = 500;

function checkHeader(name: string, description: string | null): void {
  const issues = new Issues();
  const trimmed = name.trim();
  if (trimmed === '') issues.add('name', 'required', 'Dê um nome ao template.');
  else if (trimmed.length > L.nameMaxLength) {
    issues.add('name', 'max', `Nome com até ${L.nameMaxLength} caracteres.`);
  }
  if (description !== null && description.length > TEMPLATE_DESCRIPTION_MAX_LENGTH) {
    issues.add(
      'description',
      'max',
      `Descrição com até ${TEMPLATE_DESCRIPTION_MAX_LENGTH} caracteres.`,
    );
  }
  issues.throwIfAny('O template tem campos inválidos.');
}

export class Template {
  private constructor(private readonly props: TemplateProps) {}

  /** Modelo a partir de uma ficha (qualquer estado): copia só a estrutura. */
  static fromMesocycle(input: {
    id: string;
    ownerId: string;
    name: string;
    description: string | null;
    source: MesocycleContent;
    now: Date;
  }): Template {
    const description = input.description?.trim() || null;
    checkHeader(input.name, description);
    const { source } = input;
    const weeks =
      source.startsOn && source.endsOn
        ? Math.ceil((daysBetween(source.startsOn, source.endsOn) + 1) / 7)
        : null;
    return new Template({
      id: input.id,
      ownerId: input.ownerId,
      name: input.name.trim(),
      description,
      structure: { focus: source.focus, weeks, sessions: structuredClone(source.sessions) },
      createdAt: input.now,
      updatedAt: input.now,
    });
  }

  static restore(props: TemplateProps): Template {
    return new Template(props);
  }

  get id(): string {
    return this.props.id;
  }

  get snapshot(): Readonly<TemplateProps> {
    return this.props;
  }

  get itemCount(): number {
    return this.props.structure.sessions.reduce((total, s) => total + s.items.length, 0);
  }

  /**
   * Conteúdo do rascunho que nasce do modelo. Sem datas: o início é do aluno e vem na edição
   * ou na ativação.
   */
  toContent(name?: string): MesocycleContent {
    return {
      name: name?.trim() || this.props.name,
      focus: this.props.structure.focus,
      startsOn: null,
      endsOn: null,
      sessions: structuredClone(this.props.structure.sessions),
    };
  }
}
