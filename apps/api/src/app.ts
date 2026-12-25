import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import {
  SimulateDeliveryRequestSchema,
  type ApiError,
  type BallEvent,
  type HealthResponse
} from '@krikbuzz/shared';
import type { DbPool } from './db/types.js';
import type { AiProvider } from './ai/provider.js';
import { createAskRouter } from './routes/ask.js';
import { createAuthRouter } from './routes/auth.js';
import { createChatRouter } from './routes/chat.js';
import { createMatchesRouter } from './routes/matches.js';
import { createPredictionsRouter } from './routes/predictions.js';
import { createPushRouter } from './routes/push.js';
import { InMemorySlidingWindowRateLimiter, type RateLimiter } from './services/rateLimiter.js';
import { requireAuth, requireRole } from './auth/middleware.js';
import {
  applyDeliveryTransaction,
  InvalidDeliveryError,
  MatchNotFoundError
} from './services/scoringPipeline.js';

export interface AppDependencies {
  db?: DbPool;
  aiProvider?: AiProvider | null;
  rateLimiter?: RateLimiter;
  allowLocalModerationFallback?: boolean;
  webDistDir?: string;
}

const __dirname = dirname(fileURLToPath(import.meta.url));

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

  app.get('/api/ready', async (_req: Request, res: Response) => {
    if (!deps.db) {
      res.status(503).json({ status: 'not_ready', db: 'unconfigured' });
      return;
    }
    try {
      await deps.db.query('SELECT 1');
      res.status(200).json({ status: 'ready', db: 'ok' });
    } catch {
      res.status(503).json({ status: 'not_ready', db: 'error' });
    }
  });

  if (deps.db) {
    const db = deps.db;
    const rateLimiter = deps.rateLimiter ?? new InMemorySlidingWindowRateLimiter();
    app.use('/api/auth', createAuthRouter(db));
    app.use('/api/push', createPushRouter(db));
    app.use('/api/matches', createMatchesRouter(db));
    app.use('/api/matches', createPredictionsRouter(db));
    app.use('/api/matches', createAskRouter(db, deps.aiProvider ?? null));
    app.use(
      '/api/matches',
      createChatRouter(db, deps.aiProvider ?? null, rateLimiter, {
        allowLocalModerationFallback: deps.allowLocalModerationFallback
      })
    );

    app.post(
      '/api/matches/:id/simulate',
      requireAuth,
      requireRole('admin'),
      async (req: Request<{ id: string }>, res: Response<{ ball: BallEvent } | ApiError>, next: NextFunction) => {
        const parsed = SimulateDeliveryRequestSchema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({
            error: {
              code: 'VALIDATION_ERROR',
              message: 'Invalid simulation delivery payload',
              details: parsed.error.flatten()
            }
          });
          return;
        }

        try {
          const result = await applyDeliveryTransaction(db, req.params.id, parsed.data, 'admin');
          res.status(201).json({ ball: result.ball });
        } catch (err) {
          if (err instanceof MatchNotFoundError) {
            res.status(404).json({
              error: { code: 'MATCH_NOT_FOUND', message: err.message }
            });
            return;
          }
          if (err instanceof InvalidDeliveryError) {
            res.status(400).json({
              error: { code: 'INVALID_DELIVERY', message: err.message }
            });
            return;
          }
          next(err);
        }
      }
    );
  }

  const candidateWebDists = [
    deps.webDistDir,
    join(__dirname, '../../web/dist'),
    join(__dirname, '../../../apps/web/dist'),
    join(process.cwd(), 'apps/web/dist')
  ].filter((p): p is string => Boolean(p));
  const webDist = candidateWebDists.find((p) => existsSync(p));
  if (process.env.SERVE_WEB === 'true' && webDist) {
    app.use(express.static(webDist));
    app.get('*', (req: Request, res: Response, next: NextFunction) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/ws')) {
        next();
        return;
      }
      res.sendFile(join(webDist, 'index.html'));
    });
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
