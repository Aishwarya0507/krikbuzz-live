import { Router, type Request, type Response } from 'express';
import {
  formatOversDisplay,
  formatRunRate,
  type ApiError,
  type BallEvent,
  type BallsReplayResponse,
  type DismissalType,
  type ExtrasType,
  type MatchesListResponse,
  type MatchSummary,
  type ScoreSnapshot
} from '@krikbuzz/shared';
import type { DbPool } from '../db/types.js';

interface MatchQueryRow {
  id: string;
  title: string;
  is_simulated: boolean;
  active_round_id: string;
  last_seq: number;
  team_a: string;
  team_b: string;
  round_status: 'live' | 'innings_break' | 'completed';
  venue: string;
  pitch_conditions: string;
  weather_conditions: string;
  time_context: string;
  innings_number: 1 | 2;
  batting_team: string;
  bowling_team: string;
  legal_balls: number;
  runs: number;
  wickets: number;
  target: number | null;
}

interface BallDbRow {
  match_id: string;
  round_id: string;
  seq: number;
  innings_number: 1 | 2;
  over_number: number;
  ball_in_over: number;
  striker: string;
  non_striker: string;
  bowler: string;
  batter_runs: number;
  extras_type: ExtrasType;
  extras_runs: number;
  is_legal: boolean;
  dismissal_type: DismissalType;
  dismissed_player: string | null;
  score_after_json: ScoreSnapshot;
  created_at: string | Date;
}

export function mapBallRowToEvent(row: BallDbRow): BallEvent {
  return {
    type: 'ball',
    matchId: row.match_id,
    roundId: row.round_id,
    seq: row.seq,
    innings: row.innings_number,
    over: row.over_number,
    ballInOver: row.ball_in_over,
    striker: row.striker,
    nonStriker: row.non_striker,
    bowler: row.bowler,
    batterRuns: row.batter_runs,
    extrasType: row.extras_type,
    extrasRuns: row.extras_runs,
    isLegal: row.is_legal,
    dismissalType: row.dismissal_type,
    dismissedPlayer: row.dismissed_player,
    scoreAfter: row.score_after_json,
    createdAt: new Date(row.created_at).toISOString()
  };
}

export async function fetchBallsSince(
  db: DbPool,
  matchId: string,
  since: number,
  upToSeq?: number
): Promise<BallEvent[]> {
  const params: unknown[] = [matchId, since];
  let sql = `
    SELECT match_id, round_id, seq, innings_number, over_number, ball_in_over,
           striker, non_striker, bowler, batter_runs, extras_type, extras_runs,
           is_legal, dismissal_type, dismissed_player, score_after_json, created_at
    FROM balls
    WHERE match_id = $1 AND seq > $2
  `;
  if (upToSeq !== undefined) {
    sql += ' AND seq <= $3';
    params.push(upToSeq);
  }
  sql += ' ORDER BY seq ASC';

  const res = await db.query<BallDbRow>(sql, params);
  return res.rows.map(mapBallRowToEvent);
}

export function createMatchesRouter(db: DbPool): Router {
  const router = Router();

  router.get('/', async (_req: Request, res: Response<MatchesListResponse>) => {
    const resRows = await db.query<MatchQueryRow>(`
      SELECT m.id, m.title, m.is_simulated, m.active_round_id, m.last_seq,
             r.team_a, r.team_b, r.status AS round_status,
             r.venue, r.pitch_conditions, r.weather_conditions, r.time_context,
             i.innings_number, i.batting_team, i.bowling_team,
             i.legal_balls, i.runs, i.wickets, i.target
      FROM matches m
      JOIN rounds r ON r.id = m.active_round_id
      JOIN innings i ON i.round_id = r.id
      WHERE i.innings_number = (
        SELECT MAX(i2.innings_number) FROM innings i2 WHERE i2.round_id = r.id
      )
      ORDER BY m.created_at ASC
    `);

    const matches: MatchSummary[] = resRows.rows.map((row) => ({
      id: row.id,
      roundId: row.active_round_id,
      title: row.title,
      isSimulated: true,
      teamA: row.team_a,
      teamB: row.team_b,
      status: row.round_status,
      lastSeq: row.last_seq,
      currentInnings: row.innings_number,
      score: {
        runs: row.runs,
        wickets: row.wickets,
        legalBalls: row.legal_balls,
        oversDisplay: formatOversDisplay(row.legal_balls),
        runRate: formatRunRate(row.runs, row.legal_balls),
        target: row.target
      }
    }));

    res.status(200).json({ matches });
  });

  router.get('/:id', async (req: Request<{ id: string }>, res: Response) => {
    const matchRes = await db.query<MatchQueryRow>(
      `
      SELECT m.id, m.title, m.is_simulated, m.active_round_id, m.last_seq,
             r.team_a, r.team_b, r.status AS round_status,
             r.venue, r.pitch_conditions, r.weather_conditions, r.time_context,
             i.innings_number, i.batting_team, i.bowling_team,
             i.legal_balls, i.runs, i.wickets, i.target
      FROM matches m
      JOIN rounds r ON r.id = m.active_round_id
      JOIN innings i ON i.round_id = r.id
      WHERE m.id = $1
      ORDER BY i.innings_number DESC
      LIMIT 1
      `,
      [req.params.id]
    );

    const row = matchRes.rows[0];
    if (!row) {
      res.status(404).json({
        error: { code: 'MATCH_NOT_FOUND', message: `Match ${req.params.id} not found` }
      } satisfies ApiError);
      return;
    }

    const recentBalls = await db.query<BallDbRow & { commentary_text: string | null; commentary_status: string | null }>(
      `
      SELECT b.match_id, b.round_id, b.seq, b.innings_number, b.over_number, b.ball_in_over,
             b.striker, b.non_striker, b.bowler, b.batter_runs, b.extras_type, b.extras_runs,
             b.is_legal, b.dismissal_type, b.dismissed_player, b.score_after_json, b.created_at,
             c.text AS commentary_text, c.status AS commentary_status
      FROM balls b
      LEFT JOIN ball_commentary c ON c.ball_id = b.id
      WHERE b.match_id = $1
      ORDER BY b.seq DESC
      LIMIT 24
      `,
      [req.params.id]
    );

    res.status(200).json({
      match: {
        id: row.id,
        roundId: row.active_round_id,
        title: row.title,
        isSimulated: true,
        teamA: row.team_a,
        teamB: row.team_b,
        battingTeam: row.batting_team,
        bowlingTeam: row.bowling_team,
        status: row.round_status,
        lastSeq: row.last_seq,
        currentInnings: row.innings_number,
        conditions: {
          venue: row.venue,
          pitch: row.pitch_conditions,
          weather: row.weather_conditions,
          timeContext: row.time_context
        },
        score: {
          runs: row.runs,
          wickets: row.wickets,
          legalBalls: row.legal_balls,
          oversDisplay: formatOversDisplay(row.legal_balls),
          runRate: formatRunRate(row.runs, row.legal_balls),
          target: row.target
        }
      },
      recentBalls: recentBalls.rows.reverse().map((r) => ({
        ...mapBallRowToEvent(r),
        commentary: r.commentary_text
          ? { text: r.commentary_text, status: r.commentary_status ?? 'pending' }
          : null
      }))
    });
  });

  router.get(
    '/:id/balls',
    async (req: Request<{ id: string }>, res: Response<BallsReplayResponse | ApiError>) => {
      const rawSince = req.query.since;
      let since = 0;

      if (rawSince !== undefined) {
        const str = String(rawSince).trim();
        if (!/^\d+$/.test(str)) {
          res.status(400).json({
            error: {
              code: 'INVALID_CURSOR',
              message: 'Query parameter "since" must be a nonnegative integer'
            }
          });
          return;
        }
        since = Number(str);
      }

      const matchExists = await db.query<{ id: string }>(
        'SELECT id FROM matches WHERE id = $1',
        [req.params.id]
      );
      if (!matchExists.rows[0]) {
        res.status(404).json({
          error: { code: 'MATCH_NOT_FOUND', message: `Match ${req.params.id} not found` }
        });
        return;
      }

      const balls = await fetchBallsSince(db, req.params.id, since);
      res.status(200).json({ balls });
    }
  );

  return router;
}
