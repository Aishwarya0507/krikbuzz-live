import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import type { ApiError, HealthResponse } from '@krikbuzz/shared';

export function createApp() {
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

  app.get('/api/health', (_req: Request, res: Response<HealthResponse>) => {
    res.status(200).json({ status: 'ok' });
  });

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
