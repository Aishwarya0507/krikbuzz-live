import { randomUUID } from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import type { ApiError } from '@krikbuzz/shared';
import type { DbPool } from '../db/types.js';
import { requireAuth } from '../auth/middleware.js';

const SubscribeSchema = z.object({
  endpoint: z.string().url().max(2000),
  keys: z.object({
    p256dh: z.string().min(1).max(500),
    auth: z.string().min(1).max(500)
  })
});

const UnsubscribeSchema = z.object({
  endpoint: z.string().url().max(2000)
});

export function createPushRouter(db: DbPool): Router {
  const router = Router();

  router.get('/public-key', (_req: Request, res: Response) => {
    const publicKey = process.env.VAPID_PUBLIC_KEY?.trim() || null;
    const enabled = process.env.PUSH_ENABLED === 'true' && Boolean(publicKey);
    res.status(200).json({ enabled, publicKey });
  });

  router.post('/subscriptions', requireAuth, async (req: Request, res: Response) => {
    const parsed = SubscribeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid push subscription payload',
          details: parsed.error.flatten()
        }
      } satisfies ApiError);
      return;
    }

    await db.query(
      `INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh, auth, active)
       VALUES ($1, $2, $3, $4, $5, TRUE)
       ON CONFLICT (endpoint) DO UPDATE
       SET user_id = EXCLUDED.user_id,
           p256dh = EXCLUDED.p256dh,
           auth = EXCLUDED.auth,
           active = TRUE`,
      [
        randomUUID(),
        req.user!.id,
        parsed.data.endpoint,
        parsed.data.keys.p256dh,
        parsed.data.keys.auth
      ]
    );

    res.status(201).json({ subscribed: true });
  });

  router.delete('/subscriptions', requireAuth, async (req: Request, res: Response) => {
    const parsed = UnsubscribeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid endpoint'
        }
      } satisfies ApiError);
      return;
    }

    await db.query(
      'UPDATE push_subscriptions SET active = FALSE WHERE user_id = $1 AND endpoint = $2',
      [req.user!.id, parsed.data.endpoint]
    );

    res.status(204).send();
  });

  return router;
}
