import { randomUUID } from 'node:crypto';
import {
  calculatePredictionPoints,
  type CreatePredictionRequest,
  type LeaderboardEntry,
  type PredictionBucket
} from '@krikbuzz/shared';
import type { DbClient, DbPool } from '../db/types.js';
import { MatchNotFoundError } from './scoringPipeline.js';

export class PredictionConflictError extends Error {
  constructor(
    public readonly code: 'STALE_ROUND' | 'OVER_LOCKED' | 'DUPLICATE_PREDICTION',
    message: string
  ) {
    super(message);
    this.name = 'PredictionConflictError';
  }
}

export class InvalidPredictionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidPredictionError';
  }
}

export interface PredictionRecord {
  id: string;
  userId: string;
  roundId: string;
  innings: number;
  over: number;
  bucket: PredictionBucket;
  submitSeq: number;
  status: 'pending' | 'settled' | 'void';
  points?: number | null;
  createdAt: string;
}

export async function submitPrediction(
  db: DbPool,
  matchId: string,
  userId: string,
  input: CreatePredictionRequest
): Promise<PredictionRecord> {
  const maxOvers = Number(process.env.DEMO_OVERS_PER_INNINGS ?? 20);
  if (input.over < 1 || input.over > maxOvers) {
    throw new InvalidPredictionError(`Over must be between 1 and ${maxOvers}`);
  }

  return db.withTransaction(async (tx) => {
    // Acquire the same match row lock as applyDeliveryTransaction to prevent first-ball boundary races
    const matchRes = await tx.query<{ active_round_id: string | null; last_seq: number }>(
      'SELECT active_round_id, last_seq FROM matches WHERE id = $1 FOR UPDATE',
      [matchId]
    );
    const match = matchRes.rows[0];
    if (!match || !match.active_round_id) {
      throw new MatchNotFoundError(matchId);
    }

    if (input.roundId && input.roundId !== match.active_round_id) {
      throw new PredictionConflictError(
        'STALE_ROUND',
        'Round has already rolled over; please predict on the current round'
      );
    }

    const inningsRes = await tx.query<{ innings_number: number; legal_balls: number }>(
      `SELECT innings_number, legal_balls
       FROM innings
       WHERE round_id = $1 AND status = 'active'
       ORDER BY innings_number DESC
       LIMIT 1`,
      [match.active_round_id]
    );
    const activeInnings = inningsRes.rows[0];
    if (!activeInnings || activeInnings.innings_number !== input.innings) {
      throw new PredictionConflictError(
        'OVER_LOCKED',
        'Predictions are only accepted for the active innings'
      );
    }

    const overRes = await tx.query<{ status: string }>(
      `SELECT status FROM overs
       WHERE round_id = $1 AND innings_number = $2 AND over_number = $3
       FOR UPDATE`,
      [match.active_round_id, input.innings, input.over]
    );
    if (overRes.rows[0]) {
      throw new PredictionConflictError(
        'OVER_LOCKED',
        `Over ${input.over} has already started and is locked`
      );
    }

    const id = randomUUID();
    const nowIso = new Date().toISOString();

    try {
      await tx.query(
        `INSERT INTO predictions (id, user_id, round_id, innings_number, over_number, bucket, submit_seq, status, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'pending', $8)`,
        [
          id,
          userId,
          match.active_round_id,
          input.innings,
          input.over,
          input.bucket,
          match.last_seq,
          nowIso
        ]
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      const pgCode = (err as { code?: string })?.code;
      if (pgCode === '23505' || msg.toLowerCase().includes('unique')) {
        throw new PredictionConflictError(
          'DUPLICATE_PREDICTION',
          `You already submitted a prediction for Innings ${input.innings}, Over ${input.over}`
        );
      }
      throw err;
    }

    return {
      id,
      userId,
      roundId: match.active_round_id,
      innings: input.innings,
      over: input.over,
      bucket: input.bucket,
      submitSeq: match.last_seq,
      status: 'pending',
      createdAt: nowIso
    };
  });
}

export async function settleOverPredictions(
  tx: DbClient,
  roundId: string,
  inningsNumber: number,
  overNumber: number,
  totalRuns: number
): Promise<number> {
  const pendingRes = await tx.query<{
    id: string;
    user_id: string;
    bucket: PredictionBucket;
  }>(
    `SELECT id, user_id, bucket
     FROM predictions
     WHERE round_id = $1 AND innings_number = $2 AND over_number = $3 AND status = 'pending'
     FOR UPDATE`,
    [roundId, inningsNumber, overNumber]
  );

  for (const pred of pendingRes.rows) {
    const { points } = calculatePredictionPoints(pred.bucket, totalRuns);
    await tx.query(
      `INSERT INTO point_awards (id, prediction_id, user_id, round_id, points)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (prediction_id) DO NOTHING`,
      [randomUUID(), pred.id, pred.user_id, roundId, points]
    );
    await tx.query(`UPDATE predictions SET status = 'settled' WHERE id = $1`, [pred.id]);
  }

  return pendingRes.rows.length;
}

export async function voidIncompleteOverPredictions(
  tx: DbClient,
  roundId: string,
  inningsNumber: number
): Promise<number> {
  const res = await tx.query<{ id: string }>(
    `UPDATE predictions
     SET status = 'void'
     WHERE round_id = $1 AND innings_number = $2 AND status = 'pending'
     RETURNING id`,
    [roundId, inningsNumber]
  );
  return res.rowCount;
}

export async function getRoundLeaderboard(
  client: DbClient,
  roundId: string
): Promise<LeaderboardEntry[]> {
  const res = await client.query<{
    user_id: string;
    name: string;
    points: string;
    exact_predictions: string;
  }>(
    `SELECT pa.user_id,
            u.name,
            COALESCE(SUM(pa.points), 0)::text AS points,
            COALESCE(SUM(CASE WHEN pa.points = 10 THEN 1 ELSE 0 END), 0)::text AS exact_predictions
     FROM point_awards pa
     JOIN users u ON u.id = pa.user_id
     WHERE pa.round_id = $1
     GROUP BY pa.user_id, u.name
     ORDER BY SUM(pa.points) DESC,
              SUM(CASE WHEN pa.points = 10 THEN 1 ELSE 0 END) DESC,
              pa.user_id ASC
     LIMIT 50`,
    [roundId]
  );

  return res.rows.map((r, idx) => ({
    rank: idx + 1,
    userId: r.user_id,
    name: r.name,
    points: Number(r.points),
    exactPredictions: Number(r.exact_predictions)
  }));
}
