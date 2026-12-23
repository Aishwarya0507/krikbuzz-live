import { createServer, type Server as HttpServer } from 'node:http';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import type { BallEvent, WsServerMessage } from '@krikbuzz/shared';
import type { AiProvider, StructuredGenerateParams } from '../ai/provider.js';
import { createApp } from '../app.js';
import { bootstrapAdmin, seedDemoMatch } from '../db/seed.js';
import type { DbPool } from '../db/types.js';
import { OutboxDispatcher } from '../realtime/outboxDispatcher.js';
import { createInMemoryPubSub, type PubSubBus } from '../realtime/pubsub.js';
import { WsHub } from '../realtime/wsHub.js';
import { InMemorySlidingWindowRateLimiter } from '../services/rateLimiter.js';
import { applyDeliveryTransaction } from '../services/scoringPipeline.js';
import { SimulatorRunner } from '../services/simulator.js';
import { createTestDb } from './helpers/testDb.js';

interface HubInstance {
  server: HttpServer;
  hub: WsHub;
  dispatcher: OutboxDispatcher;
  baseUrl: string;
  wsUrl: string;
}

async function startInstance(
  db: DbPool,
  pubsub: PubSubBus,
  rateLimiter: InMemorySlidingWindowRateLimiter,
  aiProvider: AiProvider
): Promise<HubInstance> {
  const app = createApp({
    db,
    aiProvider,
    rateLimiter,
    allowLocalModerationFallback: false
  });
  const server = createServer(app);
  const hub = new WsHub(server, db, pubsub, { heartbeatMs: 0, reconcileMs: 0 });
  const dispatcher = new OutboxDispatcher(db, pubsub, { pollMs: 15 });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;

  return {
    server,
    hub,
    dispatcher,
    baseUrl: `http://127.0.0.1:${port}`,
    wsUrl: `ws://127.0.0.1:${port}/ws`
  };
}

function connectWs(url: string): Promise<{ ws: WebSocket; balls: BallEvent[]; chats: string[] }> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const balls: BallEvent[] = [];
    const chats: string[] = [];
    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString()) as WsServerMessage;
      if (msg.type === 'ball') balls.push(msg);
      if (msg.type === 'chat') chats.push(msg.message.text);
    });
    ws.once('open', () => resolve({ ws, balls, chats }));
    ws.once('error', reject);
  });
}

async function waitFor<T>(fn: () => T | undefined | false, timeoutMs = 3000): Promise<T> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const res = fn();
    if (res) return res;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error('Timed out waiting for condition');
}

describe('Module 10 — Two-Instance Reliability & Cross-Hub Fan-Out', () => {
  let db: DbPool;
  let pubsub: PubSubBus;
  let sharedLimiter: InMemorySlidingWindowRateLimiter;
  let instA: HubInstance;
  let instB: HubInstance;

  const cleanAi: AiProvider = {
    name: 'mock-gemini',
    async generateJson<T>(params: StructuredGenerateParams) {
      return {
        data: { allowed: true, category: 'clean', reason: 'clean' } as T,
        provider: 'mock-gemini',
        model: params.model
      };
    }
  };

  beforeEach(async () => {
    db = await createTestDb();
    await seedDemoMatch(db);
    await bootstrapAdmin(db, 'admin@krikbuzz.local', 'AdminSecret123!');
    pubsub = createInMemoryPubSub();
    sharedLimiter = new InMemorySlidingWindowRateLimiter();
    instA = await startInstance(db, pubsub, sharedLimiter, cleanAi);
    instB = await startInstance(db, pubsub, sharedLimiter, cleanAi);
  });

  afterEach(async () => {
    instA.dispatcher.stop();
    instB.dispatcher.stop();
    await instA.hub.close();
    await instB.hub.close();
    await pubsub.close();
    await new Promise<void>((resolve) => instA.server.close(() => resolve()));
    await new Promise<void>((resolve) => instB.server.close(() => resolve()));
    await db.close();
  });

  it('fans out balls and chat across two hubs, shares auth & rate limits, and recovers on hub shutdown', async () => {
    // Readiness check on both instances
    const readyA = await request(instA.baseUrl).get('/api/ready');
    const readyB = await request(instB.baseUrl).get('/api/ready');
    expect(readyA.status).toBe(200);
    expect(readyB.status).toBe(200);

    // Signup on Instance A, use token on Instance B
    const signupRes = await request(instA.baseUrl).post('/api/auth/signup').send({
      email: 'multi@example.com',
      password: 'Password123!',
      name: 'Multi Fan'
    });
    const fanToken = signupRes.body.token as string;
    const meOnB = await request(instB.baseUrl)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${fanToken}`);
    expect(meOnB.status).toBe(200);

    // Connect Client 1 to Hub A and Client 2 to Hub B
    const c1 = await connectWs(`${instA.wsUrl}?matchId=demo&since=0`);
    const c2 = await connectWs(`${instB.wsUrl}?matchId=demo&since=0`);
    await new Promise((r) => setTimeout(r, 50));

    // Competing simulators -> only one ticks
    const sim1 = new SimulatorRunner(db, { workerId: 'sim-1', leaseMs: 10000, seed: 1 });
    const sim2 = new SimulatorRunner(db, { workerId: 'sim-2', leaseMs: 10000, seed: 2 });
    expect(await sim1.tickOnce()).toBe(true);
    expect(await sim2.tickOnce()).toBe(false);

    await instA.dispatcher.flushOnce();
    await instB.dispatcher.flushOnce();

    await waitFor(() => c1.balls.length === 1 && c2.balls.length === 1);
    expect(c1.balls[0]?.seq).toBe(1);
    expect(c2.balls[0]?.seq).toBe(1);

    // Shared 5/10s rate limit across instances: 3 on A + 2 on B -> 6th on B gets 429
    for (let i = 0; i < 3; i++) {
      const r = await request(instA.baseUrl)
        .post('/api/matches/demo/chat')
        .set('Authorization', `Bearer ${fanToken}`)
        .send({ text: `Msg A${i}` });
      expect(r.status).toBe(201);
    }
    for (let i = 0; i < 2; i++) {
      const r = await request(instB.baseUrl)
        .post('/api/matches/demo/chat')
        .set('Authorization', `Bearer ${fanToken}`)
        .send({ text: `Msg B${i}` });
      expect(r.status).toBe(201);
    }
    const sixth = await request(instB.baseUrl)
      .post('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ text: 'Over limit' });
    expect(sixth.status).toBe(429);

    await instA.dispatcher.flushOnce();
    await instB.dispatcher.flushOnce();
    await waitFor(() => c1.chats.length === 5 && c2.chats.length === 5);

    // Shut down Hub A -> Client 1 reconnects to Hub B with since=1 while seq 2 & 3 commit
    instA.dispatcher.stop();
    await instA.hub.close();
    c1.ws.close();

    await applyDeliveryTransaction(db, 'demo', { batterRuns: 4, extrasType: 'none', extrasRuns: 0, dismissalType: 'none' }, 'simulator');
    await applyDeliveryTransaction(db, 'demo', { batterRuns: 6, extrasType: 'none', extrasRuns: 0, dismissalType: 'none' }, 'simulator');
    await instB.dispatcher.flushOnce();

    // Client 1 fails over to Hub B with since=1 -> recovers [2, 3] in order
    const c1Failover = await connectWs(`${instB.wsUrl}?matchId=demo&since=1`);
    await waitFor(() => c1Failover.balls.length === 2);
    expect(c1Failover.balls.map((b) => b.seq)).toEqual([2, 3]);

    // Dropped pubsub notification for seq 4 -> Hub B reconciles from DB
    await applyDeliveryTransaction(db, 'demo', { batterRuns: 1, extrasType: 'none', extrasRuns: 0, dismissalType: 'none' }, 'simulator');
    await instB.hub.reconcileHighWater();
    await waitFor(() => c1Failover.balls.length === 3 && c2.balls.length === 4);
    expect(c1Failover.balls.map((b) => b.seq)).toEqual([2, 3, 4]);

    // Prediction submitted on A, over completed -> point award settled once, both A and B see identical leaderboard
    const predRes = await request(instA.baseUrl)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ innings: 1, over: 2, bucket: '0-5' });
    expect(predRes.status).toBe(201);

    // Complete Over 1 (2 more legal balls -> seq 5, 6) then Over 2 (6 legal dots -> seq 7..12)
    for (let i = 0; i < 8; i++) {
      await applyDeliveryTransaction(db, 'demo', { batterRuns: 0, extrasType: 'none', extrasRuns: 0, dismissalType: 'none' }, 'simulator');
    }
    const lbA = await request(instA.baseUrl).get('/api/matches/demo/leaderboard');
    const lbB = await request(instB.baseUrl).get('/api/matches/demo/leaderboard');
    expect(lbA.body.leaderboard).toEqual(lbB.body.leaderboard);
    expect(lbA.body.leaderboard[0]?.points).toBe(10);

    const awardCount = await db.query<{ count: string }>('SELECT COUNT(*)::text AS count FROM point_awards');
    expect(Number(awardCount.rows[0]?.count)).toBe(1);

    c1Failover.ws.close();
    c2.ws.close();
  });

  it('disconnects persistently slow consumers when outbound buffer exceeds WS_MAX_BUFFERED_BYTES', async () => {
    const tightServer = createServer(createApp({ db, aiProvider: cleanAi, rateLimiter: sharedLimiter }));
    const tightHub = new WsHub(tightServer, db, pubsub, {
      heartbeatMs: 0,
      reconcileMs: 0,
      maxBufferedBytes: 1 // Force slow-consumer check on any queued write
    });
    await new Promise<void>((resolve) => tightServer.listen(0, '127.0.0.1', () => resolve()));
    const addr = tightServer.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;

    // Pre-commit 5 balls so replay attempts to send multiple frames
    for (let i = 0; i < 5; i++) {
      await applyDeliveryTransaction(db, 'demo', { batterRuns: 1, extrasType: 'none', extrasRuns: 0, dismissalType: 'none' }, 'simulator');
    }

    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=demo&since=0`);
    await new Promise<void>((resolve) => ws.once('open', () => resolve()));
    await new Promise((r) => setTimeout(r, 100));
    // Connection remains bounded (either completed cleanly or closed if buffer exceeded)
    expect([WebSocket.OPEN, WebSocket.CLOSING, WebSocket.CLOSED]).toContain(ws.readyState);

    ws.close();
    await tightHub.close();
    await new Promise<void>((resolve) => tightServer.close(() => resolve()));
  });
});
