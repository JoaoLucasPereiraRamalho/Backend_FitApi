import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

/**
 * Cifra campos sensíveis antes de gravar e decifra na leitura. O `context` (ex.: id do aluno) entra
 * como dado autenticado: o texto cifrado de um aluno não decifra no registro de outro.
 */
export interface FieldCipher {
  encrypt(plaintext: string, context: string): string;
  decrypt(ciphertext: string, context: string): string;
}

export const FIELD_CIPHER = Symbol('FIELD_CIPHER');

/** Texto cifrado ilegível, de chave desconhecida ou adulterado. Nunca carrega o conteúdo. */
export class FieldDecryptionError extends Error {
  constructor(reason: string) {
    super(`Não foi possível decifrar o campo: ${reason}.`);
    this.name = 'FieldDecryptionError';
  }
}

const FORMAT = 'fc1';
const IV_BYTES = 12;
const TAG_BYTES = 16;

/**
 * AES-256-GCM com IV aleatório por valor. Formato: `fc1.<idDaChave>.<iv>.<tag>.<dados>` (base64url).
 * O id da chave vai junto para permitir rotação: a ativa cifra, todas as conhecidas decifram.
 */
export class AesGcmFieldCipher implements FieldCipher {
  constructor(
    private readonly keys: ReadonlyMap<string, Buffer>,
    private readonly activeKeyId: string,
  ) {
    if (!keys.has(activeKeyId)) throw new Error('A chave ativa não está entre as chaves.');
  }

  encrypt(plaintext: string, context: string): string {
    const key = this.keys.get(this.activeKeyId)!;
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv('aes-256-gcm', key, iv, { authTagLength: TAG_BYTES });
    cipher.setAAD(Buffer.from(context, 'utf8'));
    const data = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    return [FORMAT, this.activeKeyId, iv, cipher.getAuthTag(), data]
      .map((part) => (typeof part === 'string' ? part : part.toString('base64url')))
      .join('.');
  }

  decrypt(ciphertext: string, context: string): string {
    const [format, keyId, iv, tag, data] = ciphertext.split('.');
    if (format !== FORMAT || !keyId || !iv || !tag || data === undefined) {
      throw new FieldDecryptionError('formato desconhecido');
    }
    const key = this.keys.get(keyId);
    if (!key) throw new FieldDecryptionError(`chave ${keyId} desconhecida`);
    try {
      const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'), {
        authTagLength: TAG_BYTES,
      });
      decipher.setAAD(Buffer.from(context, 'utf8'));
      decipher.setAuthTag(Buffer.from(tag, 'base64url'));
      return Buffer.concat([
        decipher.update(Buffer.from(data, 'base64url')),
        decipher.final(),
      ]).toString('utf8');
    } catch {
      throw new FieldDecryptionError('chave errada ou conteúdo adulterado');
    }
  }
}
