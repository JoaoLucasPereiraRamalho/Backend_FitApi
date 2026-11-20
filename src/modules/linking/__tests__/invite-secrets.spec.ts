import {
  generateInviteCode,
  generateInviteToken,
  hashInviteToken,
  normalizeInviteCode,
} from '../invite-secrets.js';

describe('segredos do convite', () => {
  it('token aleatório de 256 bits e hash SHA-256 que não revela o token', () => {
    const first = generateInviteToken();
    const second = generateInviteToken();

    expect(first.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(first.token).not.toBe(second.token);
    expect(first.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(first.tokenHash).toBe(hashInviteToken(first.token));
  });

  it('código com as iniciais do treinador e 6 caracteres sem letras ambíguas', () => {
    expect(generateInviteCode('João Silva')).toMatch(/^JS-[0-9A-HJKMNP-TV-Z]{6}$/);
    expect(generateInviteCode('Maria da Conceição Souza')).toMatch(/^MS-/);
    expect(generateInviteCode('Ana')).toMatch(/^A-/);
    expect(generateInviteCode('   ')).toMatch(/^FT-/);
  });

  it('aceita o código digitado sem hífen, com espaços ou em minúsculas', () => {
    expect(normalizeInviteCode('js-7k2qx9')).toBe('JS-7K2QX9');
    expect(normalizeInviteCode(' JS 7K2QX9 ')).toBe('JS-7K2QX9');
    expect(normalizeInviteCode('js7k2qx9')).toBe('JS-7K2QX9');
  });
});
