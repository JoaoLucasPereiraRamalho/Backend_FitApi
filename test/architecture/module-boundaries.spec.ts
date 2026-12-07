import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const SRC = join(ROOT, 'src');

/** docs/ESTRUTURA.md, seção 5: quem pode importar quem entre os módulos. */
const MODULE_MATRIX: Record<string, string[]> = {
  identity: [],
  linking: ['identity'],
  files: ['linking'],
  library: ['identity', 'files'],
  notifications: ['identity'],
  prescription: ['linking', 'library', 'notifications'],
  execution: ['identity', 'library', 'prescription'],
  students: ['identity', 'linking', 'execution'],
  gamification: ['identity', 'execution', 'notifications'],
  progress: ['students', 'prescription', 'execution', 'gamification'],
  messaging: ['linking', 'notifications'],
  feedback: ['identity'],
  videos: ['identity', 'linking', 'library', 'notifications'],
};

const PERSISTENCE = [
  /^@prisma\//,
  /^prisma$/,
  /^src\/generated\/prisma\//,
  /^src\/platform\/database\//,
];
const NEST = [/^@nestjs\//];

interface Import {
  from: string;
  /** Caminho a partir da raiz do repositório (src/...) para imports relativos; o pacote, senão. */
  to: string;
  line: number;
}

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      // Fakes de teste podem reaproveitar os de outro módulo; as regras valem para o código que roda.
      return entry.name === 'generated' || entry.name === '__tests__' ? [] : sources(path);
    }
    return entry.name.endsWith('.ts') && !entry.name.endsWith('.spec.ts') ? [path] : [];
  });
}

const IMPORT =
  /(?:^|\s)(?:import|export)\s[^'"]*?from\s+'([^']+)'|import\(\s*'([^']+)'\s*\)|^import\s+'([^']+)'/gm;

function importsOf(file: string): Import[] {
  const source = readFileSync(file, 'utf8');
  const from = relative(ROOT, file);
  return [...source.matchAll(IMPORT)].map((match) => {
    const specifier = (match[1] ?? match[2] ?? match[3])!;
    const line = source.slice(0, match.index).split('\n').length;
    if (!specifier.startsWith('.')) return { from, to: specifier, line };
    const target = resolve(dirname(file), specifier.replace(/\.js$/, '.ts'));
    return { from, to: relative(ROOT, target), line };
  });
}

const moduleOf = (path: string) => /^src\/modules\/([^/]+)\//.exec(path)?.[1] ?? null;
const layerOf = (path: string) =>
  /^src\/modules\/[^/]+\/(domain|application|api|infrastructure)\//.exec(path)?.[1] ?? null;
const show = (i: Import) => `${i.from}:${i.line} → ${i.to}`;

describe('fronteiras entre módulos e camadas (ESTRUTURA.md, seção 5)', () => {
  const imports = sources(SRC).flatMap(importsOf);

  it('lê os imports do código', () => {
    expect(imports.length).toBeGreaterThan(1500);
  });

  it('todo import relativo aponta para um arquivo que existe', () => {
    const missing = imports.filter(
      (i) =>
        i.to.startsWith('src/') &&
        !i.to.startsWith('src/generated/') &&
        !existsSync(join(ROOT, i.to)),
    );
    expect(missing.map(show)).toEqual([]);
  });

  it('outro módulo só é acessado pelo index.ts dele', () => {
    const violations = imports.filter((i) => {
      const [own, target] = [moduleOf(i.from), moduleOf(i.to)];
      return own && target && own !== target && !/^src\/modules\/[^/]+\/index\.ts$/.test(i.to);
    });
    expect(violations.map(show)).toEqual([]);
  });

  it('a matriz de dependências é respeitada', () => {
    const violations = imports.filter((i) => {
      const [own, target] = [moduleOf(i.from), moduleOf(i.to)];
      return own && target && own !== target && !(MODULE_MATRIX[own] ?? []).includes(target);
    });
    expect(violations.map(show)).toEqual([]);
  });

  it('todo módulo está na matriz', () => {
    const modules = readdirSync(join(SRC, 'modules'));
    expect(modules.filter((name) => !(name in MODULE_MATRIX))).toEqual([]);
  });

  it('domain/ não importa NestJS, Prisma, application/, api/ nem infrastructure/', () => {
    const violations = imports.filter(
      (i) =>
        layerOf(i.from) === 'domain' &&
        ([...PERSISTENCE, ...NEST].some((rule) => rule.test(i.to)) ||
          ['application', 'api', 'infrastructure'].includes(layerOf(i.to) ?? '')),
    );
    expect(violations.map(show)).toEqual([]);
  });

  it('api/ não importa infrastructure/ nem Prisma', () => {
    const violations = imports.filter(
      (i) =>
        layerOf(i.from) === 'api' &&
        (layerOf(i.to) === 'infrastructure' || PERSISTENCE.some((rule) => rule.test(i.to))),
    );
    expect(violations.map(show)).toEqual([]);
  });

  it('controller de módulo não importa repository nem Prisma', () => {
    const violations = imports.filter(
      (i) =>
        i.from.startsWith('src/modules/') &&
        i.from.endsWith('.controller.ts') &&
        (i.to.endsWith('.repository.ts') || PERSISTENCE.some((rule) => rule.test(i.to))),
    );
    expect(violations.map(show)).toEqual([]);
  });

  it('platform/ e shared-kernel/ nunca importam modules/; shared-kernel/ não importa platform/', () => {
    const violations = imports.filter(
      (i) =>
        (/^src\/(platform|shared-kernel)\//.test(i.from) && i.to.startsWith('src/modules/')) ||
        (i.from.startsWith('src/shared-kernel/') && i.to.startsWith('src/platform/')),
    );
    expect(violations.map(show)).toEqual([]);
  });
});
