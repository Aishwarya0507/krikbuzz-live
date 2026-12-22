import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import type { ApiError, HealthResponse } from '@krikbuzz/shared';
import type { DbPool } from './db/types.js';
import { createAuthRouter } from './routes/auth.js';
import { requireAuth, requireRole } from './auth/middleware.js';

export interface AppDependencies {
  db?: DbPool;
}

export function createApp(deps: AppDependencies = {}) {
  const app = express();

  const allowedOrigins = (process.env.ALLOWED_ORIGINS ?? 'http://localhost:5173')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin || allowedOrigins.includes(origin)) {
          callback(null, true);
          return;
        }
        callback(null, false);
      },
      credentials: true
    })
  );

  app.use(express.json({ limit: '64kb' }));
  app.use(cookieParser());

  app.get('/api/health', (_req: Request, res: Response<HealthResponse>) => {
    res.status(200).json({ status: 'ok' });
  });

  if (deps.db) {
    app.use('/api/auth', createAuthRouter(deps.db));

    // Admin-only guard verified in Module 02; scoring pipeline wired in Module 03
    app.post(
      '/api/matches/:id/simulate',
      requireAuth,
      requireRole('admin'),
      (_req: Request, res: Response<ApiError>) => {
        res.status(501).json({
          error: {
            code: 'NOT_IMPLEMENTED',
            message: 'Simulation pipeline will be enabled in Module 03'
          }
        });
      }
    );
  }

  app.use((_req: Request, res: Response<ApiError>) => {
    res.status(404).json({
      error: {
        code: 'NOT_FOUND',
        message: 'Route not found'
      }
    });
  });

  app.use((err: unknown, _req: Request, res: Response<ApiError>, _next: NextFunction) => {
    const message = err instanceof Error ? err.message : 'Internal server error';
    res.status(500).json({
      error: {
        code: 'INTERNAL_ERROR',
        message
      }
    });
  });

  return app;
}
