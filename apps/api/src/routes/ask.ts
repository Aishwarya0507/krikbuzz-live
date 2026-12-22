import { Router, type NextFunction, type Request, type Response } from 'express';
import { AskRequestSchema, type ApiError, type AskResponse } from '@krikbuzz/shared';
import type { DbPool } from '../db/types.js';
import type { AiProvider } from '../ai/provider.js';
import { AskService } from '../ai/askService.js';
import { MatchNotFoundError } from '../services/scoringPipeline.js';

export function createAskRouter(db: DbPool, aiProvider: AiProvider | null): Router {
  const router = Router();
  const askService = new AskService(db, aiProvider);

  router.post(
    '/:id/ask',
    async (
      req: Request<{ id: string }>,
      res: Response<AskResponse | ApiError>,
      next: NextFunction
    ) => {
      const parsed = AskRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Question must be a non-empty string up to 300 characters',
            details: parsed.error.flatten()
          }
        });
        return;
      }

      try {
        const answer = await askService.answerQuestion(req.params.id, parsed.data.question);
        res.status(200).json(answer);
      } catch (err) {
        if (err instanceof MatchNotFoundError) {
          res.status(404).json({
            error: { code: 'MATCH_NOT_FOUND', message: err.message }
          });
          return;
        }
        next(err);
      }
    }
  );

  router.get('/:id/highlights', async (req: Request<{ id: string }>, res: Response) => {
    const matchRes = await db.query<{ active_round_id: string | null }>(
      'SELECT active_round_id FROM matches WHERE id = $1',
      [req.params.id]
    );
    const activeRoundId = matchRes.rows[0]?.active_round_id;
    if (!activeRoundId) {
      res.status(404).json({
        error: { code: 'MATCH_NOT_FOUND', message: `Match ${req.params.id} not found` }
      } satisfies ApiError);
      return;
    }

    const rows = await db.query<{
      round_id: string;
      innings_number: number;
      highlights_json: string[];
      created_at: string | Date;
    }>(
      `SELECT ih.round_id, ih.innings_number, ih.highlights_json, ih.created_at
       FROM innings_highlights ih
       JOIN rounds r ON r.id = ih.round_id
       WHERE r.match_id = $1 AND ih.status = 'ready'
       ORDER BY r.round_number DESC, ih.innings_number DESC
       LIMIT 2`,
      [req.params.id]
    );

    res.status(200).json({
      matchId: req.params.id,
      roundId: activeRoundId,
      summaries: rows.rows.map((r) => ({
        roundId: r.round_id,
        innings: r.innings_number,
        highlights: r.highlights_json,
        createdAt: new Date(r.created_at).toISOString()
      }))
    });
  });

  return router;
}
