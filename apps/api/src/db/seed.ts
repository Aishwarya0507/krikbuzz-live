import { randomUUID } from 'node:crypto';
import type { DbClient, DbPool } from './types.js';
import { hashPassword } from '../auth/password.js';

const TEAM_A = 'India';
const TEAM_B = 'Pakistan';

const SQUAD_A = [
  { name: 'Rohit Sharma', role: 'batter', order: 1, runs: 412, wickets: 0, matches: 12 },
  { name: 'Yashasvi Jaiswal', role: 'batter', order: 2, runs: 356, wickets: 0, matches: 12 },
  { name: 'Virat Kohli', role: 'batter', order: 3, runs: 389, wickets: 0, matches: 12 },
  { name: 'Suryakumar Yadav', role: 'batter', order: 4, runs: 340, wickets: 0, matches: 12 },
  { name: 'Rishabh Pant', role: 'keeper', order: 5, runs: 258, wickets: 0, matches: 11 },
  { name: 'Hardik Pandya', role: 'allrounder', order: 6, runs: 214, wickets: 11, matches: 12 },
  { name: 'Ravindra Jadeja', role: 'allrounder', order: 7, runs: 142, wickets: 13, matches: 12 },
  { name: 'Axar Patel', role: 'allrounder', order: 8, runs: 105, wickets: 14, matches: 11 },
  { name: 'Kuldeep Yadav', role: 'bowler', order: 9, runs: 18, wickets: 18, matches: 12 },
  { name: 'Jasprit Bumrah', role: 'bowler', order: 10, runs: 11, wickets: 21, matches: 12 },
  { name: 'Arshdeep Singh', role: 'bowler', order: 11, runs: 6, wickets: 19, matches: 12 }
] as const;

const SQUAD_B = [
  { name: 'Babar Azam', role: 'batter', order: 1, runs: 438, wickets: 0, matches: 12 },
  { name: 'Mohammad Rizwan', role: 'keeper', order: 2, runs: 380, wickets: 0, matches: 12 },
  { name: 'Fakhar Zaman', role: 'batter', order: 3, runs: 305, wickets: 0, matches: 12 },
  { name: 'Saim Ayub', role: 'batter', order: 4, runs: 265, wickets: 2, matches: 12 },
  { name: 'Iftikhar Ahmed', role: 'allrounder', order: 5, runs: 210, wickets: 6, matches: 11 },
  { name: 'Shadab Khan', role: 'allrounder', order: 6, runs: 162, wickets: 12, matches: 12 },
  { name: 'Imad Wasim', role: 'allrounder', order: 7, runs: 98, wickets: 14, matches: 12 },
  { name: 'Shaheen Afridi', role: 'bowler', order: 8, runs: 39, wickets: 20, matches: 12 },
  { name: 'Naseem Shah', role: 'bowler', order: 9, runs: 22, wickets: 16, matches: 12 },
  { name: 'Haris Rauf', role: 'bowler', order: 10, runs: 9, wickets: 17, matches: 12 },
  { name: 'Abrar Ahmed', role: 'bowler', order: 11, runs: 4, wickets: 13, matches: 10 }
] as const;

export async function createRoundWithSquads(
  tx: DbClient,
  matchId: string,
  roundNumber: number
): Promise<string> {
  const roundId = `round_${matchId}_${roundNumber}`;

  await tx.query(
    `INSERT INTO rounds (
       id, match_id, round_number, team_a, team_b,
       venue, pitch_conditions, weather_conditions, time_context, status
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'live')
     ON CONFLICT (match_id, round_number) DO NOTHING`,
    [
      roundId,
      matchId,
      roundNumber,
      TEAM_A,
      TEAM_B,
      'Wankhede Stadium, Mumbai',
      'Flat batting surface with true bounce and quick outfield',
      'Clear evening, 24C, light dew expected in second innings',
      'Night match under floodlights'
    ]
  );

  await tx.query(
    `INSERT INTO innings (id, round_id, innings_number, batting_team, bowling_team, legal_balls, runs, wickets, status)
     VALUES ($1, $2, 1, $3, $4, 0, 0, 0, 'active')
     ON CONFLICT (round_id, innings_number) DO NOTHING`,
    [`${roundId}_inn_1`, roundId, TEAM_A, TEAM_B]
  );

  for (const p of SQUAD_A) {
    await tx.query(
      `INSERT INTO players (id, round_id, team, name, role, batting_order, career_sim_runs, career_sim_wickets, career_sim_matches)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (id) DO NOTHING`,
      [`${roundId}_a_${p.order}`, roundId, TEAM_A, p.name, p.role, p.order, p.runs, p.wickets, p.matches]
    );
  }

  for (const p of SQUAD_B) {
    await tx.query(
      `INSERT INTO players (id, round_id, team, name, role, batting_order, career_sim_runs, career_sim_wickets, career_sim_matches)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (id) DO NOTHING`,
      [`${roundId}_b_${p.order}`, roundId, TEAM_B, p.name, p.role, p.order, p.runs, p.wickets, p.matches]
    );
  }

  return roundId;
}

export async function seedDemoMatch(db: DbPool): Promise<{ matchId: string; roundId: string }> {
  const matchId = process.env.DEMO_MATCH_ID ?? 'demo';

  const existing = await db.query<{ active_round_id: string | null }>(
    'SELECT active_round_id FROM matches WHERE id = $1',
    [matchId]
  );

  if (existing.rows[0]?.active_round_id) {
    const activeRoundId = existing.rows[0].active_round_id;
    const roundRow = await db.query<{ team_a: string }>(
      'SELECT team_a FROM rounds WHERE id = $1',
      [activeRoundId]
    );
    if (roundRow.rows[0]?.team_a === 'Bengaluru Blasters') {
      await db.withTransaction(async (tx) => {
        await tx.query(
          `UPDATE matches SET title = $2 WHERE id = $1`,
          [matchId, 'India vs Pakistan — Simulated Demo']
        );
        await tx.query(
          `UPDATE rounds SET team_a = $2, team_b = $3, venue = $4 WHERE id = $1`,
          [activeRoundId, TEAM_A, TEAM_B, 'Wankhede Stadium, Mumbai']
        );
        await tx.query(
          `UPDATE innings
           SET batting_team = CASE WHEN batting_team = 'Bengaluru Blasters' THEN $2 ELSE $3 END,
               bowling_team = CASE WHEN bowling_team = 'Bengaluru Blasters' THEN $2 ELSE $3 END
           WHERE round_id = $1`,
          [activeRoundId, TEAM_A, TEAM_B]
        );
        for (const p of SQUAD_A) {
          await tx.query(
            `UPDATE players SET team = $2, name = $3, role = $4 WHERE id = $1`,
            [`${activeRoundId}_a_${p.order}`, TEAM_A, p.name, p.role]
          );
        }
        for (const p of SQUAD_B) {
          await tx.query(
            `UPDATE players SET team = $2, name = $3, role = $4 WHERE id = $1`,
            [`${activeRoundId}_b_${p.order}`, TEAM_B, p.name, p.role]
          );
        }
      });
    }
    return { matchId, roundId: activeRoundId };
  }

  const roundId = `round_${matchId}_1`;

  await db.withTransaction(async (tx) => {
    await tx.query(
      `INSERT INTO matches (id, title, is_simulated, active_round_id, last_seq, state_version)
       VALUES ($1, $2, TRUE, $3, 0, 1)
       ON CONFLICT (id) DO NOTHING`,
      [matchId, 'India vs Pakistan — Simulated Demo', roundId]
    );

    await createRoundWithSquads(tx, matchId, 1);
  });

  return { matchId, roundId };
}

export async function bootstrapAdmin(
  db: DbPool,
  email: string,
  password: string,
  name = 'Krikbuzz Admin'
): Promise<string> {
  const normalized = email.trim().toLowerCase();
  const passwordHash = await hashPassword(password);
  const existing = await db.query<{ id: string }>('SELECT id FROM users WHERE email = $1', [normalized]);

  if (existing.rows[0]) {
    await db.query(`UPDATE users SET role = 'admin', password_hash = $1 WHERE id = $2`, [
      passwordHash,
      existing.rows[0].id
    ]);
    return existing.rows[0].id;
  }

  const id = randomUUID();
  await db.query(
    `INSERT INTO users (id, email, password_hash, name, role) VALUES ($1, $2, $3, $4, 'admin')`,
    [id, normalized, passwordHash, name]
  );
  return id;
}
