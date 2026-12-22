import { Router, type Request, type Response } from 'express';
import {
  CreatePredictionRequestSchema,
  type ApiError,
  type LeaderboardResponse,
  type PredictionBucket
} from '@krikbuzz/shared';
import type { DbPool } from '../db/types.js';
import { requireAuth } from '../auth/middleware.js';
import {
  getRoundLeaderboard,
  InvalidPredictionError,
  PredictionConflictError,
  submitPrediction
} from '../services/predictionService.js';
import { MatchNotFoundError } from '../services/scoringPipeline.js';

export function createPredictionsRouter(db: DbPool): Router {
  const router = Router();

  router.post(
    '/:id/predictions',
    requireAuth,
    async (req: Request<{ id: string }>, res: Response) => {
      const parsed = CreatePredictionRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Invalid prediction payload; bucket must be 0-5, 6-10, or 11+',
            details: parsed.error.flatten()
          }
        } satisfies ApiError);
        return;
      }

      try {
        const prediction = await submitPrediction(db, req.params.id, req.user!.id, parsed.data);
        res.status(201).json({ prediction });
      } catch (err) {
        if (err instanceof MatchNotFoundError) {
          res.status(404).json({
            error: { code: 'MATCH_NOT_FOUND', message: err.message }
          } satisfies ApiError);
          return;
        }
        if (err instanceof InvalidPredictionError) {
          res.status(400).json({
            error: { code: 'INVALID_OVER', message: err.message }
          } satisfies ApiError);
          return;
        }
        if (err instanceof PredictionConflictError) {
          res.status(409).json({
            error: { code: err.code, message: err.message }
          } satisfies ApiError);
          return;
        }
        throw err;
      }
    }
  );

  router.get(
    '/:id/predictions/me',
    requireAuth,
    async (req: Request<{ id: string }>, res: Response) => {
      const matchRes = await db.query<{ active_round_id: string | null }>(
        'SELECT active_round_id FROM matches WHERE id = $1',
        [req.params.id]
      );
      const roundId = matchRes.rows[0]?.active_round_id;
      if (!roundId) {
        res.status(404).json({
          error: { code: 'MATCH_NOT_FOUND', message: `Match ${req.params.id} not found` }
        } satisfies ApiError);
        return;
      }

      const inningsRes = await db.query<{ innings_number: number; legal_balls: number }>(
        `SELECT innings_number, legal_balls
         FROM innings
         WHERE round_id = $1 AND status = 'active'
         ORDER BY innings_number DESC
         LIMIT 1`,
        [roundId]
      );
      const activeInnings = inningsRes.rows[0];
      const currentInnings = activeInnings?.innings_number ?? 1;
      const maxOvers = Number(process.env.DEMO_OVERS_PER_INNINGS ?? 20);
      const currentOverStarted = await db.query<{ over_number: number }>(
        `SELECT COALESCE(MAX(over_number), 0) AS over_number
         FROM overs WHERE round_id = $1 AND innings_number = $2`,
        [roundId, currentInnings]
      );
      const highestLockedOver = currentOverStarted.rows[0]?.over_number ?? 0;
      const nextOver = highestLockedOver + 1;
      const currentOpenOver = nextOver <= maxOvers ? nextOver : null;

      const predsRes = await db.query<{
        id: string;
        innings_number: number;
        over_number: number;
        bucket: PredictionBucket;
        status: 'pending' | 'settled' | 'void';
        points: number | null;
        created_at: string | Date;
      }>(
        `SELECT p.id, p.innings_number, p.over_number, p.bucket, p.status,
                pa.points, p.created_at
         FROM predictions p
         LEFT JOIN point_awards pa ON pa.prediction_id = p.id
         WHERE p.user_id = $1 AND p.round_id = $2
         ORDER BY p.innings_number DESC, p.over_number DESC`,
        [req.user!.id, roundId]
      );

      res.status(200).json({
        roundId,
        currentInnings,
        currentOpenOver,
        predictions: predsRes.rows.map((r) => ({
          id: r.id,
          innings: r.innings_number,
          over: r.over_number,
          bucket: r.bucket,
          status: r.status,
          points: r.points,
          createdAt: new Date(r.created_at).toISOString()
        }))
      });
    }
  );

  router.get(
    '/:id/leaderboard',
    async (req: Request<{ id: string }>, res: Response<LeaderboardResponse | ApiError>) => {
      const matchRes = await db.query<{ active_round_id: string | null }>(
        'SELECT active_round_id FROM matches WHERE id = $1',
        [req.params.id]
      );
      const roundId = matchRes.rows[0]?.active_round_id;
      if (!roundId) {
        res.status(404).json({
          error: { code: 'MATCH_NOT_FOUND', message: `Match ${req.params.id} not found` }
        });
        return;
      }

      const leaderboard = await getRoundLeaderboard(db, roundId);
      res.status(200).json({
        matchId: req.params.id,
        roundId,
        leaderboard
      });
    }
  );

  return router;
}
