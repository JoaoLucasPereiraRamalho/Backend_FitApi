import { generateKeyPairSync, sign, type KeyObject } from 'node:crypto';
import { Controller, Get, Headers, Inject, Injectable, Res } from '@nestjs/common';
import { CLOCK, type Clock } from '../../../platform/clock-and-ids/index.js';
import { UnitOfWork } from '../../../platform/database/index.js';
import { NotFoundError } from '../../../shared-kernel/errors/index.js';
import { studentHeaderSchema } from './sync-push.schema.js';

const KEY_ID = 'spike-powersync-1';
const AUDIENCE = 'powersync';
const TOKEN_TTL_SECONDS = 300;

const base64url = (value: string | Buffer) => Buffer.from(value).toString('base64url');

/**
 * Chave do spike do PowerSync: gerada ao subir o processo e mantida só em memória. O serviço
 * PowerSync lê a parte pública em /v1/spike/powersync/jwks; reiniciar a API troca a chave e os
 * tokens antigos deixam de valer, o que basta para o spike.
 */
@Injectable()
export class SpikePowerSyncKeys {
  private readonly privateKey: KeyObject;
  readonly jwk: Record<string, unknown>;

  constructor() {
    const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    this.privateKey = privateKey;
    this.jwk = { ...publicKey.export({ format: 'jwk' }), kid: KEY_ID, alg: 'RS256', use: 'sig' };
  }

  signToken(subject: string, issuedAt: Date): { token: string; expiresAt: Date } {
    const iat = Math.floor(issuedAt.getTime() / 1000);
    const exp = iat + TOKEN_TTL_SECONDS;
    const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: KEY_ID }));
    const payload = base64url(JSON.stringify({ sub: subject, aud: AUDIENCE, iat, exp }));
    const signature = sign('RSA-SHA256', Buffer.from(`${header}.${payload}`), this.privateKey);
    return {
      token: `${header}.${payload}.${base64url(signature)}`,
      expiresAt: new Date(exp * 1000),
    };
  }
}

/**
 * Endpoints só da branch spike/sync. O token identifica o aluno pelo `sub`, que o sync config usa
 * em auth.user_id(). Sem autenticação ainda (FT-10), o aluno vem de X-Student-Id.
 */
@Controller('spike/powersync')
export class SpikePowerSyncAuthController {
  constructor(
    private readonly keys: SpikePowerSyncKeys,
    private readonly uow: UnitOfWork,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** O serviço PowerSync espera o JWKS cru ({ keys }), então a resposta não passa pelo envelope { data }. */
  @Get('jwks')
  jwks(@Res() reply: { send(body: unknown): unknown }): void {
    reply.send({ keys: [this.keys.jwk] });
  }

  @Get('token')
  async token(
    @Headers('x-student-id') rawStudentId: unknown,
  ): Promise<{ token: string; expiresAt: string }> {
    const studentId = studentHeaderSchema.parse(rawStudentId);
    const student = await this.uow.run((tx) =>
      tx.user.findFirst({ where: { id: studentId, role: 'STUDENT', deletedAt: null } }),
    );
    if (!student) throw new NotFoundError('Aluno não encontrado.');
    const { token, expiresAt } = this.keys.signToken(student.id, this.clock.now());
    return { token, expiresAt: expiresAt.toISOString() };
  }
}
