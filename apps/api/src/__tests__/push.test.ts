import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { seedDemoMatch } from '../db/seed.js';
import type { DbPool } from '../db/types.js';
import { WicketPushWorker, type PushNotificationBody, type PushSender } from '../services/pushWorker.js';
import { applyDeliveryTransaction } from '../services/scoringPipeline.js';
import { createTestDb } from './helpers/testDb.js';

describe('Module 14 — Wicket Push Notifications', () => {
  let db: DbPool;

  beforeEach(async () => {
    db = await createTestDb();
    await seedDemoMatch(db);
  });

  afterEach(async () => {
    await db.close();
  });

  it('registers/unregisters push subscriptions, sends deduplicated wicket push, and cleans up 410 Gone', async () => {
    const app = createApp({ db });

    const keyRes = await request(app).get('/api/push/public-key');
    expect(keyRes.status).toBe(200);

    // Unauthenticated subscribe -> 401
    const unauth = await request(app).post('/api/push/subscriptions').send({
      endpoint: 'https://push.example.com/sub1',
      keys: { p256dh: 'p256', auth: 'auth' }
    });
    expect(unauth.status).toBe(401);

    const signupRes = await request(app).post('/api/auth/signup').send({
      email: 'pushfan@example.com',
      password: 'Password123!',
      name: 'Push Fan'
    });
    const token = signupRes.body.token as string;

    // Subscribe two endpoints (sub1 active, sub2 will return 410 Gone)
    const sub1 = await request(app)
      .post('/api/push/subscriptions')
      .set('Authorization', `Bearer ${token}`)
      .send({
        endpoint: 'https://push.example.com/sub1',
        keys: { p256dh: 'key1', auth: 'auth1' }
      });
    expect(sub1.status).toBe(201);

    const sub2 = await request(app)
      .post('/api/push/subscriptions')
      .set('Authorization', `Bearer ${token}`)
      .send({
        endpoint: 'https://push.example.com/sub2',
        keys: { p256dh: 'key2', auth: 'auth2' }
      });
    expect(sub2.status).toBe(201);

    // Simulate a wicket delivery -> creates wicket_push outbox job
    await applyDeliveryTransaction(
      db,
      'demo',
      { batterRuns: 0, extrasType: 'none', extrasRuns: 0, dismissalType: 'bowled' },
      'simulator'
    );

    const sent: Array<{ endpoint: string; payload: PushNotificationBody }> = [];
    const mockSender: PushSender = {
      async send(sub, payload) {
        if (sub.endpoint.endsWith('/sub2')) {
          const err = new Error('Gone') as Error & { statusCode: number };
          err.statusCode = 410;
          throw err;
        }
        sent.push({ endpoint: sub.endpoint, payload });
      }
    };

    const worker = new WicketPushWorker(db, mockSender);
    const processed = await worker.processNextBatch();
    expect(processed).toBe(1);
    expect(sent).toHaveLength(1);
    expect(sent[0]?.payload.tag).toBe('wicket-demo-1');
    expect(sent[0]?.payload.title).toContain('WICKET!');

    // Re-running worker does NOT duplicate notification
    expect(await worker.processNextBatch()).toBe(0);
    expect(sent).toHaveLength(1);

    // sub2 was deactivated after 410 Gone
    const activeRes = await db.query<{ endpoint: string }>(
      'SELECT endpoint FROM push_subscriptions WHERE active = TRUE'
    );
    expect(activeRes.rows.map((r) => r.endpoint)).toEqual(['https://push.example.com/sub1']);

    // Unsubscribe sub1
    const delRes = await request(app)
      .delete('/api/push/subscriptions')
      .set('Authorization', `Bearer ${token}`)
      .send({ endpoint: 'https://push.example.com/sub1' });
    expect(delRes.status).toBe(204);
  });
});
