import type { NextFunction, Request, Response } from 'express';
import type { ApiError, PublicUser, UserRole } from '@krikbuzz/shared';
import { verifyAccessToken } from './tokens.js';

declare module 'express-serve-static-core' {
  interface Request {
    user?: PublicUser;
  }
}

export function requireAuth(req: Request, res: Response<ApiError>, next: NextFunction): void {
  const header = req.header('authorization');
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({
      error: { code: 'UNAUTHORIZED', message: 'Missing or invalid Bearer token' }
    });
    return;
  }

  const token = header.slice('Bearer '.length).trim();
  try {
    const payload = verifyAccessToken(token);
    req.user = {
      id: payload.sub,
      email: payload.email,
      name: payload.name,
      role: payload.role
    };
    next();
  } catch {
    res.status(401).json({
      error: { code: 'UNAUTHORIZED', message: 'Invalid or expired token' }
    });
  }
}

export function requireRole(role: UserRole) {
  return (req: Request, res: Response<ApiError>, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({
        error: { code: 'UNAUTHORIZED', message: 'Authentication required' }
      });
      return;
    }
    if (req.user.role !== role) {
      res.status(403).json({
        error: { code: 'FORBIDDEN', message: `Requires ${role} role` }
      });
      return;
    }
    next();
  };
}
