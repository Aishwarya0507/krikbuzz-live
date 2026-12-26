import { randomUUID } from 'node:crypto';
import { Router, type NextFunction, type Request, type Response } from 'express';
import {
  ChatRequestSchema,
  type ApiError,
  type ChatMessage,
  type WsServerMessage
} from '@krikbuzz/shared';
import type { DbPool } from '../db/types.js';
import type { AiProvider } from '../ai/provider.js';
import {
  ModerationUnavailableError,
  moderateChatMessage
} from '../ai/moderationService.js';
import { requireAuth } from '../auth/middleware.js';
import type { RateLimiter } from '../services/rateLimiter.js';

interface ChatRow {
  id: string;
  match_id: string;
  user_id: string;
  user_name: string;
  text: string;
  created_at: string | Date;
}

export interface ChatRouterOptions {
  allowLocalModerationFallback?: boolean;
}

export function createChatRouter(
  db: DbPool,
  aiProvider: AiProvider | null,
  rateLimiter: RateLimiter,
  options?: ChatRouterOptions
): Router {
  const router = Router();
  const maxPerWindow = Number(process.env.CHAT_RATE_LIMIT_COUNT ?? 5);
  const windowMs = Number(process.env.CHAT_RATE_WINDOW_MS ?? 10000);
  const allowFallback =
    options?.allowLocalModerationFallback ??
    (process.env.ALLOW_LOCAL_MODERATION_FALLBACK === 'true' ||
      process.env.USE_PGLITE === 'true' ||
      process.env.NODE_ENV === 'development');

  router.get('/:id/chat', async (req: Request<{ id: string }>, res: Response) => {
    const matchExists = await db.query<{ id: string }>(
      'SELECT id FROM matches WHERE id = $1',
      [req.params.id]
    );
    if (!matchExists.rows[0]) {
      res.status(404).json({
        error: { code: 'MATCH_NOT_FOUND', message: `Match ${req.params.id} not found` }
      } satisfies ApiError);
      return;
    }

    const rows = await db.query<ChatRow>(
      `SELECT id, match_id, user_id, user_name, text, created_at
       FROM chat_messages
       WHERE match_id = $1 AND moderation_status = 'accepted'
       ORDER BY created_at DESC
       LIMIT 50`,
      [req.params.id]
    );

    const messages: ChatMessage[] = rows.rows.reverse().map((r) => ({
      id: r.id,
      matchId: r.match_id,
      userId: r.user_id,
      userName: r.user_name,
      text: r.text,
      createdAt: new Date(r.created_at).toISOString()
    }));

    res.status(200).json({ matchId: req.params.id, messages });
  });

  router.post(
    '/:id/chat',
    requireAuth,
    async (
      req: Request<{ id: string }>,
      res: Response<{ message: ChatMessage } | ApiError>,
      next: NextFunction
    ) => {
      const parsed = ChatRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Chat message must be 1 to 500 characters',
            details: parsed.error.flatten()
          }
        });
        return;
      }

      const matchId = req.params.id;
      const matchExists = await db.query<{ id: string }>(
        'SELECT id FROM matches WHERE id = $1',
        [matchId]
      );
      if (!matchExists.rows[0]) {
        res.status(404).json({
          error: { code: 'MATCH_NOT_FOUND', message: `Match ${matchId} not found` }
        });
        return;
      }

      // 1. Atomic rolling-window rate limit BEFORE calling AI
      let rl;
      try {
        rl = await rateLimiter.consume(
          `chat:${matchId}:${req.user!.id}`,
          maxPerWindow,
          windowMs
        );
      } catch {
        res.status(503).json({
          error: {
            code: 'RATE_LIMITER_UNAVAILABLE',
            message: 'Chat rate limiter temporarily unavailable'
          }
        });
        return;
      }

      if (!rl.allowed) {
        res.setHeader('Retry-After', String(Math.ceil(rl.retryAfterMs / 1000)));
        res.status(429).json({
          error: {
            code: 'RATE_LIMITED',
            message: `Rate limit exceeded: max ${maxPerWindow} messages per ${windowMs / 1000} seconds`
          }
        });
        return;
      }

      // 2. AI moderation BEFORE broadcast
      let modResult;
      try {
        modResult = await moderateChatMessage(aiProvider, parsed.data.text, {
          allowLocalFallbackWhenNoProvider: allowFallback
        });
      } catch (err) {
        if (err instanceof ModerationUnavailableError) {
          res.status(503).json({
            error: { code: 'MODERATION_UNAVAILABLE', message: err.message }
          });
          return;
        }
        next(err);
        return;
      }

      const msgId = randomUUID();
      const nowIso = new Date().toISOString();

      if (!modResult.allowed) {
        await db.query(
          `INSERT INTO chat_messages (id, match_id, user_id, user_name, text, moderation_status, moderation_reason, created_at)
           VALUES ($1, $2, $3, $4, $5, 'rejected', $6, $7)`,
          [msgId, matchId, req.user!.id, req.user!.name, parsed.data.text, modResult.reason, nowIso]
        );
        res.status(422).json({
          error: {
            code: 'MODERATION_REJECTED',
            message: modResult.reason || 'Message rejected by chat moderation'
          }
        });
        return;
      }

      const chatMessage: ChatMessage = {
        id: msgId,
        matchId,
        userId: req.user!.id,
        userName: req.user!.name,
        text: parsed.data.text,
        createdAt: nowIso
      };

      const wsEvent: WsServerMessage = {
        type: 'chat',
        message: chatMessage
      };

      await db.withTransaction(async (tx) => {
        await tx.query(
          `INSERT INTO chat_messages (id, match_id, user_id, user_name, text, moderation_status, moderation_reason, created_at)
           VALUES ($1, $2, $3, $4, $5, 'accepted', $6, $7)`,
          [msgId, matchId, req.user!.id, req.user!.name, parsed.data.text, modResult.reason, nowIso]
        );

        await tx.query(
          `INSERT INTO outbox_jobs (id, job_key, job_type, payload_json)
           VALUES ($1, $2, 'chat_broadcast', $3::jsonb)`,
          [randomUUID(), `chat_broadcast:${msgId}`, JSON.stringify({ event: wsEvent })]
        );
      });

      res.status(201).json({ message: chatMessage });
    }
  );

  return router;
}
