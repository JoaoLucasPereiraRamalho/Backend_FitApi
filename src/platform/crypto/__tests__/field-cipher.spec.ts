import { AesGcmFieldCipher, FieldDecryptionError } from '../field-cipher.js';

const key1 = Buffer.alloc(32, 1);
const key2 = Buffer.alloc(32, 2);

describe('AesGcmFieldCipher', () => {
  const cipher = new AesGcmFieldCipher(new Map([['k1', key1]]), 'k1');

  it('cifra com IV novo a cada vez e decifra o original', () => {
    const first = cipher.encrypt('Hipertensão leve', 'aluno-1');
    const second = cipher.encrypt('Hipertensão leve', 'aluno-1');

    expect(first).toMatch(/^fc1\.k1\./);
    expect(first).not.toContain('Hipertens');
    expect(first).not.toBe(second);
    expect(cipher.decrypt(first, 'aluno-1')).toBe('Hipertensão leve');
  });

  it('chave errada, outro contexto ou conteúdo adulterado falham', () => {
    const token = cipher.encrypt('Asma', 'aluno-1');
    const wrongKey = new AesGcmFieldCipher(new Map([['k1', key2]]), 'k1');
    const parts = token.split('.');
    parts[4] = Buffer.from('outro').toString('base64url');

    expect(() => wrongKey.decrypt(token, 'aluno-1')).toThrow(FieldDecryptionError);
    expect(() => cipher.decrypt(token, 'aluno-2')).toThrow(FieldDecryptionError);
    expect(() => cipher.decrypt(parts.join('.'), 'aluno-1')).toThrow(FieldDecryptionError);
    expect(() => cipher.decrypt('texto puro', 'aluno-1')).toThrow(FieldDecryptionError);
  });

  it('rotação: a nova chave cifra e a antiga continua decifrando o que já existe', () => {
    const old = cipher.encrypt('Diabetes', 'aluno-1');
    const rotated = new AesGcmFieldCipher(
      new Map([
        ['k1', key1],
        ['k2', key2],
      ]),
      'k2',
    );

    expect(rotated.decrypt(old, 'aluno-1')).toBe('Diabetes');
    expect(rotated.encrypt('Diabetes', 'aluno-1')).toMatch(/^fc1\.k2\./);
    expect(() => cipher.decrypt(rotated.encrypt('x', 'aluno-1'), 'aluno-1')).toThrow(
      /chave k2 desconhecida/,
    );
  });

  it('a mensagem de erro nunca traz o conteúdo', () => {
    const token = cipher.encrypt('Losartana 50 mg', 'aluno-1');
    try {
      cipher.decrypt(token, 'outro');
    } catch (error) {
      expect(String(error)).not.toContain('Losartana');
    }
  });
});
