import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { runMigrations } from '../db/migrate.js';
import { bootstrapAdmin, seedDemoMatch } from '../db/seed.js';
import type { DbPool } from '../db/types.js';
import { createTestDb } from './helpers/testDb.js';

describe('Module 02 — Database, Accounts, Roles & Sessions', () => {
  let db: DbPool;

  beforeEach(async () => {
    db = await createTestDb();
  });

  afterEach(async () => {
    await db.close();
  });

  it('runs migrations idempotently and seeds demo match with conditions & 22 players', async () => {
    const secondRun = await runMigrations(db);
    expect(secondRun).toEqual([]);

    const seeded = await seedDemoMatch(db);
    expect(seeded.matchId).toBe('demo');

    const roundRes = await db.query<{ venue: string; pitch_conditions: string }>(
      'SELECT venue, pitch_conditions FROM rounds WHERE id = $1',
      [seeded.roundId]
    );
    expect(roundRes.rows[0]?.venue).toContain('Aurora Stadium');

    const playersRes = await db.query<{ count: string }>(
      'SELECT COUNT(*)::text AS count FROM players WHERE round_id = $1',
      [seeded.roundId]
    );
    expect(Number(playersRes.rows[0]?.count)).toBe(22);
  });

  it('rolls back failed transactions without partial writes', async () => {
    await expect(
      db.withTransaction(async (tx) => {
        await tx.query(
          `INSERT INTO users (id, email, password_hash, name, role)
           VALUES ('u_tx', 'tx@example.com', 'hash', 'Tx User', 'fan')`
        );
        throw new Error('simulated failure');
      })
    ).rejects.toThrow('simulated failure');

    const res = await db.query('SELECT id FROM users WHERE id = $1', ['u_tx']);
    expect(res.rows).toHaveLength(0);
  });

  it('supports signup (always fan), duplicate rejection, login, refresh rotation, and logout', async () => {
    const app = createApp({ db });
    const agent = request.agent(app);

    // Attempt role escalation via signup -> server must ignore and force 'fan'
    const signupRes = await agent.post('/api/auth/signup').send({
      email: 'FanUser@Example.com',
      password: 'Password123!',
      name: 'Fan User',
      role: 'admin'
    });
    expect(signupRes.status).toBe(201);
    expect(signupRes.body.user.email).toBe('fanuser@example.com');
    expect(signupRes.body.user.role).toBe('fan');
    expect(typeof signupRes.body.token).toBe('string');

    // Duplicate email (case-insensitive)
    const dupRes = await agent.post('/api/auth/signup').send({
      email: 'fanuser@example.com',
      password: 'Password123!',
      name: 'Duplicate'
    });
    expect(dupRes.status).toBe(409);

    // Wrong password
    const badLogin = await agent.post('/api/auth/login').send({
      email: 'fanuser@example.com',
      password: 'wrong-password'
    });
    expect(badLogin.status).toBe(401);

    // Valid login
    const loginRes = await agent.post('/api/auth/login').send({
      email: 'fanuser@example.com',
      password: 'Password123!'
    });
    expect(loginRes.status).toBe(200);
    const token: string = loginRes.body.token;

    // Authenticated /me
    const meRes = await agent.get('/api/auth/me').set('Authorization', `Bearer ${token}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.user.role).toBe('fan');

    // Refresh rotates token using cookie
    const refreshRes = await agent.post('/api/auth/refresh');
    expect(refreshRes.status).toBe(200);
    expect(typeof refreshRes.body.token).toBe('string');

    // Logout revokes session
    const logoutRes = await agent.post('/api/auth/logout');
    expect(logoutRes.status).toBe(204);

    // Refresh after logout fails
    const postLogoutRefresh = await agent.post('/api/auth/refresh');
    expect(postLogoutRefresh.status).toBe(401);
  });

  it('enforces server-side fan vs admin roles on /api/matches/:id/simulate', async () => {
    await seedDemoMatch(db);
    await bootstrapAdmin(db, 'admin@krikbuzz.local', 'AdminSecret123!');
    const app = createApp({ db });

    // Unauthenticated -> 401
    const unauth = await request(app).post('/api/matches/demo/simulate').send({ batterRuns: 1 });
    expect(unauth.status).toBe(401);

    // Fan -> 403
    const fanSignup = await request(app).post('/api/auth/signup').send({
      email: 'regularfan@example.com',
      password: 'Password123!',
      name: 'Regular Fan'
    });
    const fanRes = await request(app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${fanSignup.body.token}`)
      .send({ batterRuns: 1 });
    expect(fanRes.status).toBe(403);

    // Admin -> passes auth & role guard (501 placeholder until Module 03)
    const adminLogin = await request(app).post('/api/auth/login').send({
      email: 'admin@krikbuzz.local',
      password: 'AdminSecret123!'
    });
    expect(adminLogin.status).toBe(200);
    expect(adminLogin.body.user.role).toBe('admin');

    const adminRes = await request(app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${adminLogin.body.token}`)
      .send({ batterRuns: 1 });
    expect(adminRes.status).toBe(501);
  });
});
