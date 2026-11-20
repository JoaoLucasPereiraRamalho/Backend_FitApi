import { argon2, randomBytes, timingSafeEqual } from 'node:crypto';
import { Injectable } from '@nestjs/common';

export interface Argon2idParams {
  /** Memória em KiB. */
  memory: number;
  passes: number;
  parallelism: number;
  tagLength: number;
  saltLength: number;
}

/**
 * Mínimo recomendado pela OWASP (Password Storage Cheat Sheet) para Argon2id: 19 MiB de
 * memória, 2 passadas e paralelismo 1.
 */
export const OWASP_ARGON2ID: Argon2idParams = {
  memory: 19_456,
  passes: 2,
  parallelism: 1,
  tagLength: 32,
  saltLength: 16,
};

const ARGON2_VERSION = 19;
const PHC = /^\$argon2id\$v=(\d+)\$m=(\d+),t=(\d+),p=(\d+)\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$/;

interface ParsedHash {
  version: number;
  memory: number;
  passes: number;
  parallelism: number;
  salt: Buffer;
  hash: Buffer;
}

function derive(
  password: string,
  salt: Buffer,
  params: Omit<Argon2idParams, 'saltLength'>,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    argon2(
      'argon2id',
      {
        message: password,
        nonce: salt,
        memory: params.memory,
        passes: params.passes,
        parallelism: params.parallelism,
        tagLength: params.tagLength,
      },
      (error, key) => (error ? reject(error) : resolve(key)),
    );
  });
}

function parse(stored: string): ParsedHash | null {
  const match = PHC.exec(stored);
  if (!match) return null;
  const [, version, memory, passes, parallelism, salt, hash] = match;
  return {
    version: Number(version),
    memory: Number(memory),
    passes: Number(passes),
    parallelism: Number(parallelism),
    salt: Buffer.from(salt ?? '', 'base64'),
    hash: Buffer.from(hash ?? '', 'base64'),
  };
}

const b64 = (bytes: Buffer) => bytes.toString('base64').replace(/=+$/, '');

/**
 * Hash de senha com o Argon2id nativo do Node (crypto.argon2, Node 24.7+), guardado na string
 * PHC padrão (`$argon2id$v=19$m=...,t=...,p=...$sal$hash`), que outras bibliotecas também leem.
 * Os parâmetros ficam dentro do hash: subir o custo não invalida as senhas já guardadas.
 */
@Injectable()
export class PasswordHasher {
  constructor(private readonly params: Argon2idParams = OWASP_ARGON2ID) {}

  async hash(password: string): Promise<string> {
    const salt = randomBytes(this.params.saltLength);
    const key = await derive(password, salt, this.params);
    const { memory, passes, parallelism } = this.params;
    const settings = `m=${memory},t=${passes},p=${parallelism}`;
    return `$argon2id$v=${ARGON2_VERSION}$${settings}$${b64(salt)}$${b64(key)}`;
  }

  async verify(password: string, stored: string): Promise<boolean> {
    const parsed = parse(stored);
    if (!parsed || parsed.version !== ARGON2_VERSION || parsed.hash.length === 0) return false;
    const key = await derive(password, parsed.salt, {
      memory: parsed.memory,
      passes: parsed.passes,
      parallelism: parsed.parallelism,
      tagLength: parsed.hash.length,
    });
    return timingSafeEqual(key, parsed.hash);
  }

  /** Hash feito com parâmetros mais fracos que os atuais; o login pode refazê-lo. */
  needsRehash(stored: string): boolean {
    const parsed = parse(stored);
    if (!parsed) return true;
    return (
      parsed.version !== ARGON2_VERSION ||
      parsed.memory < this.params.memory ||
      parsed.passes < this.params.passes ||
      parsed.parallelism !== this.params.parallelism ||
      parsed.hash.length < this.params.tagLength
    );
  }
}
