import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { bootstrapAdmin, seedDemoMatch } from '../db/seed.js';
import type { DbPool } from '../db/types.js';
import { SimulatorRunner } from '../services/simulator.js';
import { createTestDb } from './helpers/testDb.js';

describe('Module 03 — Scoring Pipeline, Simulator & Round Rollover', () => {
  let db: DbPool;

  beforeEach(async () => {
    db = await createTestDb();
    await seedDemoMatch(db);
  });

  afterEach(async () => {
    await db.close();
  });

  it('processes admin /simulate through the atomic pipeline and creates grounded outbox jobs', async () => {
    await bootstrapAdmin(db, 'admin@krikbuzz.local', 'AdminSecret123!');
    const app = createApp({ db });

    const loginRes = await request(app).post('/api/auth/login').send({
      email: 'admin@krikbuzz.local',
      password: 'AdminSecret123!'
    });
    const token = loginRes.body.token as string;

    // 1. Valid boundary
    const fourRes = await request(app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${token}`)
      .send({ batterRuns: 4, extrasType: 'none', extrasRuns: 0, dismissalType: 'none' });

    expect(fourRes.status).toBe(201);
    expect(fourRes.body.ball.seq).toBe(1);
    expect(fourRes.body.ball.scoreAfter.runs).toBe(4);
    expect(fourRes.body.ball.scoreAfter.oversDisplay).toBe('0.1');

    // 2. Invalid cricket input -> 400 and no seq advance
    const badRes = await request(app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${token}`)
      .send({ batterRuns: 3, extrasType: 'wide', extrasRuns: 1 });
    expect(badRes.status).toBe(400);

    // 3. Wicket delivery -> creates wicket_push and ai_commentary with matchConditions
    const wicketRes = await request(app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${token}`)
      .send({ batterRuns: 0, extrasType: 'none', extrasRuns: 0, dismissalType: 'bowled' });
    expect(wicketRes.status).toBe(201);
    expect(wicketRes.body.ball.seq).toBe(2);
    expect(wicketRes.body.ball.scoreAfter.wickets).toBe(1);

    const outboxRes = await db.query<{ job_type: string; payload_json: Record<string, unknown> }>(
      'SELECT job_type, payload_json FROM outbox_jobs ORDER BY created_at ASC'
    );
    const jobTypes = outboxRes.rows.map((r) => r.job_type);
    expect(jobTypes).toContain('ball_broadcast');
    expect(jobTypes).toContain('ai_commentary');
    expect(jobTypes).toContain('wicket_push');

    const aiJob = outboxRes.rows.find((r) => r.job_type === 'ai_commentary');
    expect(aiJob?.payload_json).toHaveProperty('matchConditions');
    expect(aiJob?.payload_json).toHaveProperty('batterStats');
    expect(aiJob?.payload_json).toHaveProperty('bowlerStats');
  });

  it('prevents competing simulator workers from double-ticking via lease fencing', async () => {
    const simA = new SimulatorRunner(db, { workerId: 'sim-A', leaseMs: 10000, seed: 101 });
    const simB = new SimulatorRunner(db, { workerId: 'sim-B', leaseMs: 10000, seed: 202 });

    const aTicked = await simA.tickOnce();
    const bTicked = await simB.tickOnce();

    expect(aTicked).toBe(true);
    expect(bTicked).toBe(false);

    const matchRes = await db.query<{ last_seq: number }>('SELECT last_seq FROM matches WHERE id = $1', ['demo']);
    expect(matchRes.rows[0]?.last_seq).toBe(1);
  });

  it('rolls over innings and rounds continuously without ever resetting seq', async () => {
    await bootstrapAdmin(db, 'admin@krikbuzz.local', 'AdminSecret123!');
    const app = createApp({ db });
    const loginRes = await request(app).post('/api/auth/login').send({
      email: 'admin@krikbuzz.local',
      password: 'AdminSecret123!'
    });
    const token = loginRes.body.token as string;

    // Score 4 runs, then 10 wickets in Innings 1 -> ends Innings 1 (target = 5)
    await request(app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${token}`)
      .send({ batterRuns: 4 });

    for (let i = 0; i < 10; i++) {
      await request(app)
        .post('/api/matches/demo/simulate')
        .set('Authorization', `Bearer ${token}`)
        .send({ batterRuns: 0, dismissalType: 'caught' });
    }

    // Innings 2 should now be active with target = 5
    const inn2Res = await db.query<{ innings_number: number; target: number; status: string }>(
      `SELECT innings_number, target, status FROM innings WHERE round_id = 'round_demo_1' AND innings_number = 2`
    );
    expect(inn2Res.rows[0]?.target).toBe(5);
    expect(inn2Res.rows[0]?.status).toBe('active');

    // Hit 6 in Innings 2 -> chase won, Round 1 completed, Round 2 opened, seq = 12 (never reset)
    const chaseRes = await request(app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${token}`)
      .send({ batterRuns: 6 });

    expect(chaseRes.status).toBe(201);
    expect(chaseRes.body.ball.seq).toBe(12);

    const matchRes = await db.query<{ active_round_id: string; last_seq: number }>(
      'SELECT active_round_id, last_seq FROM matches WHERE id = $1',
      ['demo']
    );
    expect(matchRes.rows[0]?.active_round_id).toBe('round_demo_2');
    expect(matchRes.rows[0]?.last_seq).toBe(12);
  });
});
