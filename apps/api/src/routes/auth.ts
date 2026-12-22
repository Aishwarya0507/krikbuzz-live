import { randomUUID } from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import {
  LoginRequestSchema,
  SignupRequestSchema,
  type ApiError,
  type AuthResponse,
  type PublicUser,
  type UserRole
} from '@krikbuzz/shared';
import type { DbPool } from '../db/types.js';
import { hashPassword, verifyPassword } from '../auth/password.js';
import {
  generateRefreshToken,
  hashRefreshToken,
  signAccessToken
} from '../auth/tokens.js';
import { requireAuth } from '../auth/middleware.js';

interface UserRow {
  id: string;
  email: string;
  password_hash: string;
  name: string;
  role: UserRole;
}

interface SessionRow {
  id: string;
  user_id: string;
  expires_at: string | Date;
  revoked_at: string | Date | null;
}

const REFRESH_COOKIE = 'kb_refresh';

function setRefreshCookie(res: Response, rawToken: string, ttlDays: number): void {
  res.cookie(REFRESH_COOKIE, rawToken, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/api/auth',
    maxAge: ttlDays * 24 * 60 * 60 * 1000
  });
}

export function createAuthRouter(db: DbPool): Router {
  const router = Router();
  const refreshTtlDays = Number(process.env.REFRESH_TOKEN_TTL_DAYS ?? 7);

  router.post(
    '/signup',
    async (req: Request, res: Response<AuthResponse | ApiError>) => {
      const parsed = SignupRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Invalid signup payload',
            details: parsed.error.flatten()
          }
        });
        return;
      }

      const email = parsed.data.email.toLowerCase();
      const passwordHash = await hashPassword(parsed.data.password);
      const userId = randomUUID();
      const rawRefresh = generateRefreshToken();
      const refreshHash = hashRefreshToken(rawRefresh);
      const expiresAt = new Date(Date.now() + refreshTtlDays * 24 * 60 * 60 * 1000);

      try {
        // Server always enforces 'fan' role on public signup
        const user: PublicUser = {
          id: userId,
          email,
          name: parsed.data.name,
          role: 'fan'
        };

        await db.withTransaction(async (tx) => {
          await tx.query(
            `INSERT INTO users (id, email, password_hash, name, role)
             VALUES ($1, $2, $3, $4, 'fan')`,
            [user.id, user.email, passwordHash, user.name]
          );
          await tx.query(
            `INSERT INTO auth_sessions (id, user_id, refresh_token_hash, expires_at)
             VALUES ($1, $2, $3, $4)`,
            [randomUUID(), user.id, refreshHash, expiresAt.toISOString()]
          );
        });

        const token = signAccessToken(user);
        setRefreshCookie(res, rawRefresh, refreshTtlDays);
        res.status(201).json({ token, user });
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : '';
        const code = (err as { code?: string })?.code;
        if (code === '23505' || msg.toLowerCase().includes('unique')) {
          res.status(409).json({
            error: { code: 'EMAIL_EXISTS', message: 'An account with this email already exists' }
          });
          return;
        }
        throw err;
      }
    }
  );

  router.post(
    '/login',
    async (req: Request, res: Response<AuthResponse | ApiError>) => {
      const parsed = LoginRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Invalid login payload',
            details: parsed.error.flatten()
          }
        });
        return;
      }

      const email = parsed.data.email.toLowerCase();
      const result = await db.query<UserRow>(
        'SELECT id, email, password_hash, name, role FROM users WHERE email = $1',
        [email]
      );
      const row = result.rows[0];

      if (!row || !(await verifyPassword(parsed.data.password, row.password_hash))) {
        res.status(401).json({
          error: { code: 'INVALID_CREDENTIALS', message: 'Invalid email or password' }
        });
        return;
      }

      const user: PublicUser = {
        id: row.id,
        email: row.email,
        name: row.name,
        role: row.role
      };

      const rawRefresh = generateRefreshToken();
      const refreshHash = hashRefreshToken(rawRefresh);
      const expiresAt = new Date(Date.now() + refreshTtlDays * 24 * 60 * 60 * 1000);

      await db.query(
        `INSERT INTO auth_sessions (id, user_id, refresh_token_hash, expires_at)
         VALUES ($1, $2, $3, $4)`,
        [randomUUID(), user.id, refreshHash, expiresAt.toISOString()]
      );

      const token = signAccessToken(user);
      setRefreshCookie(res, rawRefresh, refreshTtlDays);
      res.status(200).json({ token, user });
    }
  );

  router.post(
    '/refresh',
    async (req: Request, res: Response<AuthResponse | ApiError>) => {
      const rawRefresh = req.cookies?.[REFRESH_COOKIE] as string | undefined;
      if (!rawRefresh) {
        res.status(401).json({
          error: { code: 'UNAUTHORIZED', message: 'Missing refresh session' }
        });
        return;
      }

      const refreshHash = hashRefreshToken(rawRefresh);
      const newRawRefresh = generateRefreshToken();
      const newRefreshHash = hashRefreshToken(newRawRefresh);
      const newExpiresAt = new Date(Date.now() + refreshTtlDays * 24 * 60 * 60 * 1000);

      const user = await db.withTransaction(async (tx) => {
        const sessionRes = await tx.query<SessionRow>(
          `SELECT id, user_id, expires_at, revoked_at
           FROM auth_sessions
           WHERE refresh_token_hash = $1
           FOR UPDATE`,
          [refreshHash]
        );
        const session = sessionRes.rows[0];
        if (!session || session.revoked_at || new Date(session.expires_at).getTime() <= Date.now()) {
          return null;
        }

        await tx.query('UPDATE auth_sessions SET revoked_at = NOW() WHERE id = $1', [session.id]);
        await tx.query(
          `INSERT INTO auth_sessions (id, user_id, refresh_token_hash, expires_at)
           VALUES ($1, $2, $3, $4)`,
          [randomUUID(), session.user_id, newRefreshHash, newExpiresAt.toISOString()]
        );

        const userRes = await tx.query<Omit<UserRow, 'password_hash'>>(
          'SELECT id, email, name, role FROM users WHERE id = $1',
          [session.user_id]
        );
        return userRes.rows[0] ?? null;
      });

      if (!user) {
        res.clearCookie(REFRESH_COOKIE, { path: '/api/auth' });
        res.status(401).json({
          error: { code: 'UNAUTHORIZED', message: 'Refresh session expired or revoked' }
        });
        return;
      }

      const token = signAccessToken(user);
      setRefreshCookie(res, newRawRefresh, refreshTtlDays);
      res.status(200).json({ token, user });
    }
  );

  router.post('/logout', async (req: Request, res: Response) => {
    const rawRefresh = req.cookies?.[REFRESH_COOKIE] as string | undefined;
    if (rawRefresh) {
      const refreshHash = hashRefreshToken(rawRefresh);
      await db.query('UPDATE auth_sessions SET revoked_at = NOW() WHERE refresh_token_hash = $1', [
        refreshHash
      ]);
    }
    res.clearCookie(REFRESH_COOKIE, { path: '/api/auth' });
    res.status(204).send();
  });

  router.get('/me', requireAuth, (req: Request, res: Response<{ user: PublicUser }>) => {
    res.status(200).json({ user: req.user! });
  });

  return router;
}
