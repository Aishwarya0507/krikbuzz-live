import { randomUUID } from 'node:crypto';
import {
  createInitialInningsState,
  reduceDelivery,
  replayInnings,
  type BallEvent,
  type DismissalType,
  type ExtrasType,
  type InningsState,
  type SimulateDeliveryRequest
} from '@krikbuzz/shared';
import type { DbClient, DbPool } from '../db/types.js';
import { createRoundWithSquads } from '../db/seed.js';
import {
  getRoundLeaderboard,
  settleOverPredictions,
  voidIncompleteOverPredictions
} from './predictionService.js';

export class MatchNotFoundError extends Error {
  constructor(matchId: string) {
    super(`Match ${matchId} not found`);
    this.name = 'MatchNotFoundError';
  }
}

export class InvalidDeliveryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidDeliveryError';
  }
}

interface MatchRow {
  id: string;
  title: string;
  active_round_id: string | null;
  last_seq: number;
  state_version: number;
}

interface RoundRow {
  id: string;
  round_number: number;
  team_a: string;
  team_b: string;
  venue: string;
  pitch_conditions: string;
  weather_conditions: string;
  time_context: string;
}

interface InningsRow {
  id: string;
  innings_number: 1 | 2;
  batting_team: string;
  bowling_team: string;
  target: number | null;
}

interface PlayerRow {
  team: string;
  name: string;
  role: string;
  batting_order: number;
}

interface BallRow {
  seq: number;
  batter_runs: number;
  extras_type: ExtrasType;
  extras_runs: number;
  dismissal_type: DismissalType;
  dismissed_player: string | null;
  striker: string;
  created_at: string | Date;
}

function getMatchPhase(overNumber: number): string {
  if (overNumber <= 6) return 'Powerplay (Overs 1-6)';
  if (overNumber <= 15) return 'Middle Overs (Overs 7-15)';
  return 'Death Overs (Overs 16-20)';
}

export interface ApplyDeliveryResult {
  ball: BallEvent;
  nextState: InningsState;
  roundRolledOverTo: string | null;
}

export async function applyDeliveryTransaction(
  db: DbPool,
  matchId: string,
  input: SimulateDeliveryRequest,
  source: 'simulator' | 'admin'
): Promise<ApplyDeliveryResult> {
  const intervalMs = Number(process.env.SIMULATOR_INTERVAL_MS ?? 2000);
  const maxOvers = Number(process.env.DEMO_OVERS_PER_INNINGS ?? 20);

  return db.withTransaction(async (tx: DbClient) => {
    const matchRes = await tx.query<MatchRow>(
      `SELECT id, title, active_round_id, last_seq, state_version
       FROM matches
       WHERE id = $1
       FOR UPDATE`,
      [matchId]
    );
    const match = matchRes.rows[0];
    if (!match || !match.active_round_id) {
      throw new MatchNotFoundError(matchId);
    }

    const roundRes = await tx.query<RoundRow>(
      `SELECT id, round_number, team_a, team_b, venue, pitch_conditions, weather_conditions, time_context
       FROM rounds
       WHERE id = $1`,
      [match.active_round_id]
    );
    const round = roundRes.rows[0];
    if (!round) {
      throw new MatchNotFoundError(matchId);
    }

    const inningsRes = await tx.query<InningsRow>(
      `SELECT id, innings_number, batting_team, bowling_team, target
       FROM innings
       WHERE round_id = $1 AND status = 'active'
       ORDER BY innings_number DESC
       LIMIT 1`,
      [round.id]
    );
    const innings = inningsRes.rows[0];
    if (!innings) {
      throw new Error(`No active innings for round ${round.id}`);
    }

    const playersRes = await tx.query<PlayerRow>(
      `SELECT team, name, role, batting_order
       FROM players
       WHERE round_id = $1
       ORDER BY batting_order ASC`,
      [round.id]
    );

    const battingOrder = playersRes.rows
      .filter((p) => p.team === innings.batting_team)
      .map((p) => p.name);
    const bowlingSquad = playersRes.rows.filter((p) => p.team === innings.bowling_team);
    const bowlersOnly = bowlingSquad
      .filter((p) => p.role === 'bowler' || p.role === 'allrounder')
      .map((p) => p.name);
    const bowlingOrder = bowlersOnly.length >= 5 ? bowlersOnly : bowlingSquad.map((p) => p.name);

    const priorBallsRes = await tx.query<BallRow>(
      `SELECT seq, batter_runs, extras_type, extras_runs, dismissal_type, dismissed_player, striker, created_at
       FROM balls
       WHERE round_id = $1 AND innings_number = $2
       ORDER BY seq ASC`,
      [round.id, innings.innings_number]
    );

    const initialState = createInitialInningsState({
      matchId,
      roundId: round.id,
      inningsNumber: innings.innings_number,
      maxOvers,
      battingTeam: innings.batting_team,
      bowlingTeam: innings.bowling_team,
      battingOrder,
      bowlingOrder,
      target: innings.target
    });

    const currentState = replayInnings(
      initialState,
      priorBallsRes.rows.map((b) => ({
        seq: b.seq,
        createdAt: new Date(b.created_at).toISOString(),
        input: {
          batterRuns: b.batter_runs,
          extrasType: b.extras_type,
          extrasRuns: b.extras_runs,
          dismissalType: b.dismissal_type,
          dismissedRole:
            b.dismissed_player && b.dismissed_player !== b.striker ? 'non_striker' : 'striker'
        }
      }))
    );

    const nextSeq = match.last_seq + 1;
    const now = new Date();
    const nowIso = now.toISOString();

    let output;
    try {
      output = reduceDelivery(currentState, input, nextSeq, nowIso);
    } catch (err) {
      throw new InvalidDeliveryError(err instanceof Error ? err.message : 'Invalid delivery');
    }

    const { ball, nextState, overCompleted } = output;
    const ballId = randomUUID();

    await tx.query(
      `INSERT INTO balls (
         id, match_id, seq, round_id, innings_number, over_number, ball_in_over,
         striker, non_striker, bowler, batter_runs, extras_type, extras_runs,
         is_legal, dismissal_type, dismissed_player, score_after_json, created_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17::jsonb, $18)`,
      [
        ballId,
        matchId,
        nextSeq,
        round.id,
        ball.innings,
        ball.over,
        ball.ballInOver,
        ball.striker,
        ball.nonStriker,
        ball.bowler,
        ball.batterRuns,
        ball.extrasType,
        ball.extrasRuns,
        ball.isLegal,
        ball.dismissalType,
        ball.dismissedPlayer,
        JSON.stringify(ball.scoreAfter),
        nowIso
      ]
    );

    // Lock over on first delivery (even wide/no-ball) and settle at 6 legal balls
    const totalDeliveryRuns = ball.batterRuns + ball.extrasRuns;
    const existingOver = await tx.query<{ id: string; total_runs: number }>(
      `SELECT id, total_runs FROM overs WHERE round_id = $1 AND innings_number = $2 AND over_number = $3 FOR UPDATE`,
      [round.id, ball.innings, ball.over]
    );

    let overTotalRuns = totalDeliveryRuns;
    if (!existingOver.rows[0]) {
      await tx.query(
        `INSERT INTO overs (id, round_id, innings_number, over_number, status, first_seq, completion_seq, total_runs)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          randomUUID(),
          round.id,
          ball.innings,
          ball.over,
          overCompleted ? 'settled' : 'locked',
          nextSeq,
          overCompleted ? nextSeq : null,
          totalDeliveryRuns
        ]
      );
    } else {
      overTotalRuns = existingOver.rows[0].total_runs + totalDeliveryRuns;
      await tx.query(
        `UPDATE overs
         SET status = CASE WHEN $2::boolean THEN 'settled' ELSE 'locked' END,
             first_seq = COALESCE(first_seq, $3::integer),
             completion_seq = CASE WHEN $2::boolean THEN $3::integer ELSE completion_seq END,
             total_runs = total_runs + $4::integer
         WHERE id = $1`,
        [existingOver.rows[0].id, overCompleted, nextSeq, totalDeliveryRuns]
      );
    }

    if (overCompleted) {
      const settledCount = await settleOverPredictions(
        tx,
        round.id,
        ball.innings,
        ball.over,
        overTotalRuns
      );
      if (settledCount > 0) {
        const leaderboard = await getRoundLeaderboard(tx, round.id);
        await tx.query(
          `INSERT INTO outbox_jobs (id, job_key, job_type, payload_json)
           VALUES ($1, $2, 'leaderboard_broadcast', $3::jsonb)`,
          [
            randomUUID(),
            `leaderboard_broadcast:${matchId}:${nextSeq}`,
            JSON.stringify({
              event: {
                type: 'leaderboard',
                matchId,
                roundId: round.id,
                leaderboard
              }
            })
          ]
        );
      }
    }

    if (nextState.inningsComplete && !overCompleted) {
      await voidIncompleteOverPredictions(tx, round.id, ball.innings);
    }

    await tx.query(
      `UPDATE innings
       SET legal_balls = $2,
           runs = $3,
           wickets = $4,
           status = $5
       WHERE id = $1`,
      [
        innings.id,
        nextState.legalBalls,
        nextState.runs,
        nextState.wickets,
        nextState.inningsComplete ? 'completed' : 'active'
      ]
    );

    // Initial pending commentary record
    await tx.query(
      `INSERT INTO ball_commentary (id, ball_id, match_id, seq, text, provider, model, status)
       VALUES ($1, $2, $3, $4, $5, 'pending', 'pending', 'pending')`,
      [randomUUID(), ballId, matchId, nextSeq, 'Commentary pending...']
    );

    // Durable outbox jobs
    await tx.query(
      `INSERT INTO outbox_jobs (id, job_key, job_type, payload_json)
       VALUES ($1, $2, 'ball_broadcast', $3::jsonb)`,
      [randomUUID(), `ball_broadcast:${matchId}:${nextSeq}`, JSON.stringify({ ball, source })]
    );

    const commentaryPayload = {
      ballId,
      matchId,
      roundId: round.id,
      seq: nextSeq,
      ball,
      matchConditions: {
        title: match.title,
        venue: round.venue,
        pitchConditions: round.pitch_conditions,
        weatherConditions: round.weather_conditions,
        timeContext: round.time_context,
        phase: getMatchPhase(ball.over)
      },
      batterStats: nextState.batterStats[ball.striker],
      bowlerStats: nextState.bowlerStats[ball.bowler],
      matchSituation: {
        innings: ball.innings,
        runs: nextState.runs,
        wickets: nextState.wickets,
        oversDisplay: ball.scoreAfter.oversDisplay,
        runRate: ball.scoreAfter.runRate,
        target: nextState.target,
        runsNeeded: nextState.target ? Math.max(0, nextState.target - nextState.runs) : null,
        ballsRemaining: maxOvers * 6 - nextState.legalBalls
      }
    };

    await tx.query(
      `INSERT INTO outbox_jobs (id, job_key, job_type, payload_json)
       VALUES ($1, $2, 'ai_commentary', $3::jsonb)`,
      [randomUUID(), `ai_commentary:${matchId}:${nextSeq}`, JSON.stringify(commentaryPayload)]
    );

    if (ball.dismissalType !== 'none') {
      await tx.query(
        `INSERT INTO outbox_jobs (id, job_key, job_type, payload_json)
         VALUES ($1, $2, 'wicket_push', $3::jsonb)`,
        [
          randomUUID(),
          `wicket_push:${matchId}:${nextSeq}`,
          JSON.stringify({
            matchId,
            roundId: round.id,
            seq: nextSeq,
            dismissedPlayer: ball.dismissedPlayer,
            dismissalType: ball.dismissalType,
            bowler: ball.bowler,
            scoreAfter: ball.scoreAfter
          })
        ]
      );
    }

    let nextActiveRoundId = round.id;
    let roundRolledOverTo: string | null = null;

    if (nextState.inningsComplete) {
      await tx.query(
        `INSERT INTO outbox_jobs (id, job_key, job_type, payload_json)
         VALUES ($1, $2, 'innings_highlights', $3::jsonb)`,
        [
          randomUUID(),
          `innings_highlights:${round.id}:${innings.innings_number}`,
          JSON.stringify({ matchId, roundId: round.id, inningsNumber: innings.innings_number })
        ]
      );

      if (innings.innings_number === 1) {
        await tx.query(
          `INSERT INTO innings (id, round_id, innings_number, batting_team, bowling_team, legal_balls, runs, wickets, target, status)
           VALUES ($1, $2, 2, $3, $4, 0, 0, 0, $5, 'active')`,
          [`${round.id}_inn_2`, round.id, round.team_b, round.team_a, nextState.runs + 1]
        );
      } else {
        await tx.query(
          `UPDATE rounds SET status = 'completed', result_text = $2, ended_at = NOW() WHERE id = $1`,
          [round.id, nextState.resultText ?? 'Match completed']
        );

        const nextRoundNumber = round.round_number + 1;
        nextActiveRoundId = await createRoundWithSquads(tx, matchId, nextRoundNumber);
        roundRolledOverTo = nextActiveRoundId;
      }
    }

    const nextTickDue = new Date(now.getTime() + intervalMs).toISOString();
    await tx.query(
      `UPDATE matches
       SET last_seq = $2,
           state_version = state_version + 1,
           active_round_id = $3,
           next_tick_due = $4
       WHERE id = $1`,
      [matchId, nextSeq, nextActiveRoundId, nextTickDue]
    );

    return { ball, nextState, roundRolledOverTo };
  });
}
