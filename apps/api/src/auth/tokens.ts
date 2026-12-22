import { createHash, randomBytes } from 'node:crypto';
import jwt from 'jsonwebtoken';
import type { PublicUser, UserRole } from '@krikbuzz/shared';

export interface AccessTokenPayload {
  sub: string;
  email: string;
  name: string;
  role: UserRole;
}

function getJwtConfig() {
  const secret = process.env.JWT_SECRET ?? 'dev-only-insecure-secret-change-in-prod';
  const issuer = process.env.JWT_ISSUER ?? 'krikbuzz-live';
  const audience = process.env.JWT_AUDIENCE ?? 'krikbuzz-api';
  const ttlSeconds = Number(process.env.ACCESS_TOKEN_TTL_SECONDS ?? 900);
  return { secret, issuer, audience, ttlSeconds };
}

export function signAccessToken(user: PublicUser): string {
  const { secret, issuer, audience, ttlSeconds } = getJwtConfig();
  const payload: AccessTokenPayload = {
    sub: user.id,
    email: user.email,
    name: user.name,
    role: user.role
  };
  return jwt.sign(payload, secret, {
    issuer,
    audience,
    expiresIn: ttlSeconds
  });
}

export function verifyAccessToken(token: string): AccessTokenPayload {
  const { secret, issuer, audience } = getJwtConfig();
  const decoded = jwt.verify(token, secret, { issuer, audience });
  if (typeof decoded === 'string' || !decoded.sub) {
    throw new Error('Invalid token payload');
  }
  return decoded as unknown as AccessTokenPayload;
}

export function generateRefreshToken(): string {
  return randomBytes(32).toString('hex');
}

export function hashRefreshToken(rawToken: string): string {
  return createHash('sha256').update(rawToken).digest('hex');
}
