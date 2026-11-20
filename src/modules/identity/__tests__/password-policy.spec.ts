import { checkPassword } from '../password-policy.js';

const rules = (password: string) => checkPassword(password).map((violation) => violation.rule);

describe('checkPassword', () => {
  it('aceita 8 caracteres com letra e número', () => {
    expect(rules('Senha123')).toEqual([]);
    expect(rules('ação 2026 é ótima')).toEqual([]);
  });

  it('aponta cada regra violada', () => {
    expect(rules('abc1')).toEqual(['min_length']);
    expect(rules('somenteletras')).toEqual(['number']);
    expect(rules('12345678')).toEqual(['letter']);
    expect(rules('')).toEqual(['min_length', 'letter', 'number']);
    expect(rules(`a1${'x'.repeat(127)}`)).toEqual(['max_length']);
  });

  it('conta caracteres, não bytes', () => {
    expect(rules('ãéíõú12')).toEqual(['min_length']);
    expect(rules('ãéíõú123')).toEqual([]);
  });
});
