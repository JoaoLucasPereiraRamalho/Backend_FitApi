import { OWASP_ARGON2ID, PasswordHasher } from '../password-hasher.js';

describe('PasswordHasher (Argon2id)', () => {
  const hasher = new PasswordHasher();

  it('grava na string PHC com os parâmetros da OWASP e sal aleatório', async () => {
    const first = await hasher.hash('Senha1234');
    const second = await hasher.hash('Senha1234');

    expect(first).toMatch(
      /^\$argon2id\$v=19\$m=19456,t=2,p=1\$[A-Za-z0-9+/]{22}\$[A-Za-z0-9+/]{43}$/,
    );
    expect(first).not.toBe(second);
    expect(first).not.toContain('Senha1234');
  });

  it('confere a senha certa e recusa a errada', async () => {
    const stored = await hasher.hash('Senha1234');

    await expect(hasher.verify('Senha1234', stored)).resolves.toBe(true);
    await expect(hasher.verify('senha1234', stored)).resolves.toBe(false);
    await expect(hasher.verify('', stored)).resolves.toBe(false);
  });

  it('confere hash feito com outros parâmetros, lidos da própria string', async () => {
    const cheap = new PasswordHasher({ ...OWASP_ARGON2ID, memory: 8_192, passes: 1 });
    const stored = await cheap.hash('Senha1234');

    await expect(hasher.verify('Senha1234', stored)).resolves.toBe(true);
    expect(hasher.needsRehash(stored)).toBe(true);
    expect(hasher.needsRehash(await hasher.hash('Senha1234'))).toBe(false);
  });

  it('recusa hash malformado ou de outro algoritmo sem lançar erro', async () => {
    await expect(hasher.verify('Senha1234', 'texto qualquer')).resolves.toBe(false);
    await expect(
      hasher.verify('Senha1234', '$argon2i$v=19$m=19456,t=2,p=1$c2FsdHNhbHQ$aGFzaA'),
    ).resolves.toBe(false);
    expect(hasher.needsRehash('texto qualquer')).toBe(true);
  });
});
