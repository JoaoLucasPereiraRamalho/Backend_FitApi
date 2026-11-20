import { createPrivateKey, createPublicKey, type KeyObject } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { errors, jwtVerify, SignJWT } from 'jose';
import {
  CLOCK,
  ID_GENERATOR,
  type Clock,
  type IdGenerator,
} from '../../platform/clock-and-ids/index.js';
import { APP_CONFIG, type AppConfig } from '../../platform/config/index.js';
import {
  AccessTokenExpiredError,
  UnauthenticatedError,
  type AccessTokenVerifier,
  type AuthenticatedUser,
} from '../../shared-kernel/auth/index.js';
import { ROLES, type Role } from '../../shared-kernel/types/index.js';

/** Fixo no servidor: o `alg` do cabeçalho nunca escolhe como validar (RFC 8725, seção 3.1). */
const ALGORITHM = 'EdDSA';

export interface SignedAccessToken {
  token: string;
  expiresIn: number;
}

const isRole = (value: unknown): value is Role =>
  typeof value === 'string' && (ROLES as readonly string[]).includes(value);

/**
 * Access token JWT assinado com Ed25519: `iss`, `aud`, `sub` (usuário), `role`, `sid`
 * (sessão), `iat`, `exp` e `jti`. A validação exige o algoritmo, o emissor, o público e todos esses campos.
 */
@Injectable()
export class AccessTokens implements AccessTokenVerifier {
  private readonly privateKey: KeyObject;
  private readonly publicKey: KeyObject;

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(ID_GENERATOR) private readonly ids: IdGenerator,
  ) {
    this.privateKey = createPrivateKey(config.jwt.privateKeyPem);
    this.publicKey = createPublicKey(this.privateKey);
  }

  async sign(user: { id: string; role: Role; sessionId: string }): Promise<SignedAccessToken> {
    const { issuer, audience, accessTokenTtlSeconds } = this.config.jwt;
    const issuedAt = Math.floor(this.clock.now().getTime() / 1000);
    const token = await new SignJWT({ role: user.role, sid: user.sessionId })
      .setProtectedHeader({ alg: ALGORITHM, typ: 'JWT' })
      .setIssuer(issuer)
      .setAudience(audience)
      .setSubject(user.id)
      .setIssuedAt(issuedAt)
      .setExpirationTime(issuedAt + accessTokenTtlSeconds)
      .setJti(this.ids.next())
      .sign(this.privateKey);
    return { token, expiresIn: accessTokenTtlSeconds };
  }

  async verify(token: string): Promise<AuthenticatedUser> {
    try {
      const { payload } = await jwtVerify(token, this.publicKey, {
        algorithms: [ALGORITHM],
        issuer: this.config.jwt.issuer,
        audience: this.config.jwt.audience,
        typ: 'JWT',
        currentDate: this.clock.now(),
        requiredClaims: ['sub', 'iat', 'exp', 'jti'],
      });
      if (!payload.sub || !isRole(payload.role) || typeof payload.sid !== 'string') {
        throw new UnauthenticatedError();
      }
      return { id: payload.sub, role: payload.role, sessionId: payload.sid };
    } catch (error) {
      if (error instanceof errors.JWTExpired) throw new AccessTokenExpiredError();
      // Assinatura, algoritmo, emissor, público ou formato inválidos: o cliente só precisa saber
      // que não está autenticado.
      throw new UnauthenticatedError();
    }
  }
}
