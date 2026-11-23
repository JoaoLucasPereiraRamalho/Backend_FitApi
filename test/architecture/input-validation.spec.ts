import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const SRC = join(import.meta.dirname, '..', '..', 'src');

function controllers(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === 'generated' ? [] : controllers(path);
    return entry.name.endsWith('.controller.ts') ? [path] : [];
  });
}

/**
 * Toda entrada do cliente passa por um schema Zod (FT-54, OWASP API3/API8): corpo, query e
 * parâmetros de rota só chegam ao caso de uso validados pelo ZodValidationPipe.
 */
describe('validação das entradas', () => {
  const files = controllers(SRC);

  it('encontra os controllers', () => {
    expect(files.length).toBeGreaterThan(15);
  });

  it('todo @Body, @Query e @Param usa o ZodValidationPipe', () => {
    const unvalidated = files.flatMap((file) => {
      const source = readFileSync(file, 'utf8');
      // Pipe guardado numa constante do arquivo (ex.: const studentId = new ZodValidationPipe(...)).
      const pipes = [...source.matchAll(/const (\w+) = new ZodValidationPipe\(/g)].map(
        (m) => m[1]!,
      );
      return source
        .split('\n')
        .map((line, index) => ({ line: line.trim(), number: index + 1 }))
        .filter(({ line }) => /@(Body|Query|Param)\(/.test(line))
        .filter(({ line }) => !line.includes('ZodValidationPipe'))
        .filter(({ line }) => !pipes.some((pipe) => new RegExp(`[(,]\\s*${pipe}\\)`).test(line)))
        .map(({ line, number }) => `${file.replace(SRC, 'src')}:${number} ${line}`);
    });
    expect(unvalidated).toEqual([]);
  });
});
