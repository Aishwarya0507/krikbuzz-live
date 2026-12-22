import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { seedDemoMatch } from '../db/seed.js';
import type { DbPool } from '../db/types.js';
import { settleOverPredictions } from '../services/predictionService.js';
import { applyDeliveryTransaction } from '../services/scoringPipeline.js';
import { createTestDb } from './helpers/testDb.js';

describe('Module 06 — Predictions, Locking Races & Leaderboard', () => {
  let db: DbPool;

  beforeEach(async () => {
    db = await createTestDb();
    await seedDemoMatch(db);
  });

  afterEach(async () => {
    await db.close();
  });

  async function signupFan(app: ReturnType<typeof createApp>, email: string, name: string) {
    const res = await request(app).post('/api/auth/signup').send({
      email,
      password: 'Password123!',
      name
    });
    return res.body.token as string;
  }

  it('rejects concurrent duplicate predictions and locks over on first delivery (even a wide)', async () => {
    const app = createApp({ db });
    const fan1Token = await signupFan(app, 'fan1@example.com', 'Fan One');
    const fan2Token = await signupFan(app, 'fan2@example.com', 'Fan Two');

    // Concurrent duplicate submission by same fan for Over 1
    const [r1, r2] = await Promise.all([
      request(app)
        .post('/api/matches/demo/predictions')
        .set('Authorization', `Bearer ${fan1Token}`)
        .send({ innings: 1, over: 1, bucket: '6-10' }),
      request(app)
        .post('/api/matches/demo/predictions')
        .set('Authorization', `Bearer ${fan1Token}`)
        .send({ innings: 1, over: 1, bucket: '0-5' })
    ]);
    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([201, 409]);

    // First delivery of Over 1 is an illegal wide -> must still lock Over 1!
    await applyDeliveryTransaction(
      db,
      'demo',
      { batterRuns: 0, extrasType: 'wide', extrasRuns: 1, dismissalType: 'none' },
      'simulator'
    );

    const lateRes = await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fan2Token}`)
      .send({ innings: 1, over: 1, bucket: '0-5' });
    expect(lateRes.status).toBe(409);
    expect(lateRes.body.error.code).toBe('OVER_LOCKED');

    // Over 2 is still open
    const over2Res = await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fan2Token}`)
      .send({ innings: 1, over: 2, bucket: '11+' });
    expect(over2Res.status).toBe(201);
  });

  it('settles once at 6 legal balls including extras and ranks leaderboard deterministically', async () => {
    const app = createApp({ db });
    const fanAToken = await signupFan(app, 'a@example.com', 'Alpha');
    const fanBToken = await signupFan(app, 'b@example.com', 'Bravo');
    const fanCToken = await signupFan(app, 'c@example.com', 'Charlie');

    // Over 1 predictions: A=6-10 (exact), B=0-5 (adj), C=11+ (adj)
    await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fanAToken}`)
      .send({ innings: 1, over: 1, bucket: '6-10' });
    await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fanBToken}`)
      .send({ innings: 1, over: 1, bucket: '0-5' });
    await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fanCToken}`)
      .send({ innings: 1, over: 1, bucket: '11+' });

    // Bowl 1 wide (+1) + 6 legal balls (1, 1, 4, 0, 1, 0) => total 8 runs -> bucket '6-10'
    await applyDeliveryTransaction(
      db,
      'demo',
      { batterRuns: 0, extrasType: 'wide', extrasRuns: 1, dismissalType: 'none' },
      'simulator'
    );
    for (const runs of [1, 1, 4, 0, 1, 0]) {
      await applyDeliveryTransaction(
        db,
        'demo',
        { batterRuns: runs, extrasType: 'none', extrasRuns: 0, dismissalType: 'none' },
        'simulator'
      );
    }

    const lbRes = await request(app).get('/api/matches/demo/leaderboard');
    expect(lbRes.status).toBe(200);
    expect(lbRes.body.leaderboard).toHaveLength(3);
    expect(lbRes.body.leaderboard[0].name).toBe('Alpha');
    expect(lbRes.body.leaderboard[0].points).toBe(10);
    expect(lbRes.body.leaderboard[0].exactPredictions).toBe(1);
    expect(lbRes.body.leaderboard[1].points).toBe(3);
    expect(lbRes.body.leaderboard[2].points).toBe(3);

    // Calling settleOverPredictions again is idempotent (0 new settlements, no double points)
    const reSettle = await db.withTransaction((tx) =>
      settleOverPredictions(tx, 'round_demo_1', 1, 1, 8)
    );
    expect(reSettle).toBe(0);
  });

  it('voids pending predictions on an incomplete final over and rejects stale roundId', async () => {
    const app = createApp({ db });
    const fanToken = await signupFan(app, 'void@example.com', 'Void Tester');

    // Predict Over 2 while Over 1 is starting
    const predRes = await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ innings: 1, over: 2, bucket: '6-10', roundId: 'round_demo_1' });
    expect(predRes.status).toBe(201);

    // All out in 10 balls (mid-Over 2) -> Over 2 never reaches 6 legal balls -> prediction must be void
    for (let i = 0; i < 10; i++) {
      await applyDeliveryTransaction(
        db,
        'demo',
        { batterRuns: 0, extrasType: 'none', extrasRuns: 0, dismissalType: 'caught' },
        'simulator'
      );
    }

    const meRes = await request(app)
      .get('/api/matches/demo/predictions/me')
      .set('Authorization', `Bearer ${fanToken}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.predictions[0].status).toBe('void');

    // Stale roundId check
    const staleRes = await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ innings: 2, over: 1, bucket: '0-5', roundId: 'round_demo_old' });
    expect(staleRes.status).toBe(409);
    expect(staleRes.body.error.code).toBe('STALE_ROUND');
  });
});
