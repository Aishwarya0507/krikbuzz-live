import { randomUUID } from 'node:crypto';
import type { DbClient, DbPool } from './types.js';
import { hashPassword } from '../auth/password.js';

const TEAM_A = 'Bengaluru Blasters';
const TEAM_B = 'Mumbai Mariners';

const SQUAD_A = [
  { name: 'Aarav Rao', role: 'batter', order: 1, runs: 412, wickets: 0, matches: 12 },
  { name: 'Vikram Sen', role: 'keeper', order: 2, runs: 356, wickets: 0, matches: 12 },
  { name: 'Rohan Kulkarni', role: 'batter', order: 3, runs: 289, wickets: 1, matches: 11 },
  { name: 'Devansh Nair', role: 'allrounder', order: 4, runs: 240, wickets: 9, matches: 12 },
  { name: 'Siddharth Verma', role: 'batter', order: 5, runs: 198, wickets: 0, matches: 10 },
  { name: 'Karan Mehta', role: 'allrounder', order: 6, runs: 154, wickets: 11, matches: 12 },
  { name: 'Nikhil Joshi', role: 'bowler', order: 7, runs: 42, wickets: 16, matches: 12 },
  { name: 'Pranav Iyer', role: 'bowler', order: 8, runs: 25, wickets: 14, matches: 11 },
  { name: 'Arjun Deshmukh', role: 'bowler', order: 9, runs: 18, wickets: 15, matches: 12 },
  { name: 'Tarun Bhat', role: 'bowler', order: 10, runs: 11, wickets: 12, matches: 10 },
  { name: 'Yashwant Gowda', role: 'bowler', order: 11, runs: 6, wickets: 10, matches: 9 }
] as const;

const SQUAD_B = [
  { name: 'Ishaan Patil', role: 'batter', order: 1, runs: 438, wickets: 0, matches: 12 },
  { name: 'Ritik Sharma', role: 'keeper', order: 2, runs: 320, wickets: 0, matches: 12 },
  { name: 'Anirudh Menon', role: 'batter', order: 3, runs: 305, wickets: 0, matches: 12 },
  { name: 'Harshvardhan Gill', role: 'allrounder', order: 4, runs: 265, wickets: 8, matches: 12 },
  { name: 'Varun Chawla', role: 'batter', order: 5, runs: 210, wickets: 2, matches: 11 },
  { name: 'Manish Tiwari', role: 'allrounder', order: 6, runs: 162, wickets: 10, matches: 12 },
  { name: 'Kabir Das', role: 'bowler', order: 7, runs: 48, wickets: 18, matches: 12 },
  { name: 'Sameer Qureshi', role: 'bowler', order: 8, runs: 29, wickets: 14, matches: 12 },
  { name: 'Deepak Negi', role: 'bowler', order: 9, runs: 15, wickets: 13, matches: 11 },
  { name: 'Raghavendra Singh', role: 'bowler', order: 10, runs: 9, wickets: 11, matches: 10 },
  { name: 'Zaid Khan', role: 'bowler', order: 11, runs: 4, wickets: 9, matches: 9 }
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
      'Aurora Stadium, Bengaluru',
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
    return { matchId, roundId: existing.rows[0].active_round_id };
  }

  const roundId = `round_${matchId}_1`;

  await db.withTransaction(async (tx) => {
    await tx.query(
      `INSERT INTO matches (id, title, is_simulated, active_round_id, last_seq, state_version)
       VALUES ($1, $2, TRUE, $3, 0, 1)
       ON CONFLICT (id) DO NOTHING`,
      [matchId, 'Krikbuzz Premier Cup — Simulated Demo', roundId]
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
