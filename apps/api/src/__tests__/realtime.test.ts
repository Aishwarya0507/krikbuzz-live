import { createServer, type Server as HttpServer } from 'node:http';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import type { BallEvent } from '@krikbuzz/shared';
import { createApp } from '../app.js';
import { seedDemoMatch } from '../db/seed.js';
import type { DbPool } from '../db/types.js';
import { OutboxDispatcher } from '../realtime/outboxDispatcher.js';
import { createInMemoryPubSub, type PubSubBus } from '../realtime/pubsub.js';
import { WsHub } from '../realtime/wsHub.js';
import { applyDeliveryTransaction } from '../services/scoringPipeline.js';
import { createTestDb } from './helpers/testDb.js';

function connectWs(url: string): Promise<{ ws: WebSocket; messages: BallEvent[] }> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const messages: BallEvent[] = [];
    ws.on('message', (data) => {
      const parsed = JSON.parse(data.toString()) as BallEvent;
      if (parsed.type === 'ball') {
        messages.push(parsed);
      }
    });
    ws.once('open', () => resolve({ ws, messages }));
    ws.once('error', reject);
  });
}

async function waitForCount(arr: unknown[], expected: number, timeoutMs = 3000): Promise<void> {
  const start = Date.now();
  while (arr.length < expected) {
    if (Date.now() - start > timeoutMs) {
      throw new Error(`Timed out waiting for ${expected} messages, got ${arr.length}`);
    }
    await new Promise((r) => setTimeout(r, 20));
  }
}

describe('Module 04 — HTTP Replay & Native WebSocket Hub', () => {
  let db: DbPool;
  let pubsub: PubSubBus;
  let server: HttpServer;
  let hub: WsHub;
  let dispatcher: OutboxDispatcher;
  let baseUrl: string;
  let wsBaseUrl: string;

  beforeEach(async () => {
    db = await createTestDb();
    await seedDemoMatch(db);
    pubsub = createInMemoryPubSub();
    const app = createApp({ db });
    server = createServer(app);
    hub = new WsHub(server, db, pubsub, {
      heartbeatMs: 0,
      reconcileMs: 0,
      replayBatchSize: 2
    });
    dispatcher = new OutboxDispatcher(db, pubsub, { pollMs: 20 });

    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    baseUrl = `http://127.0.0.1:${port}`;
    wsBaseUrl = `ws://127.0.0.1:${port}/ws`;
  });

  afterEach(async () => {
    dispatcher.stop();
    await hub.close();
    await pubsub.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await db.close();
  });

  it('serves GET /api/matches and ordered GET /api/matches/:id/balls?since=', async () => {
    for (let i = 0; i < 4; i++) {
      await applyDeliveryTransaction(
        db,
        'demo',
        { batterRuns: 1, extrasType: 'none', extrasRuns: 0, dismissalType: 'none' },
        'simulator'
      );
    }

    const matchesRes = await request(baseUrl).get('/api/matches');
    expect(matchesRes.status).toBe(200);
    expect(matchesRes.body.matches).toHaveLength(1);
    expect(matchesRes.body.matches[0].id).toBe('demo');
    expect(matchesRes.body.matches[0].isSimulated).toBe(true);
    expect(matchesRes.body.matches[0].lastSeq).toBe(4);

    const replayRes = await request(baseUrl).get('/api/matches/demo/balls?since=2');
    expect(replayRes.status).toBe(200);
    expect(replayRes.body.balls.map((b: BallEvent) => b.seq)).toEqual([3, 4]);

    const badCursor = await request(baseUrl).get('/api/matches/demo/balls?since=-1');
    expect(badCursor.status).toBe(400);
  });

  it('streams replay before live and recovers exact missed balls after disconnect', async () => {
    // Commit 3 balls before connecting
    for (let i = 0; i < 3; i++) {
      await applyDeliveryTransaction(
        db,
        'demo',
        { batterRuns: 1, extrasType: 'none', extrasRuns: 0, dismissalType: 'none' },
        'simulator'
      );
    }
    await dispatcher.flushOnce();

    // Connect with since=1 -> expects [2, 3]
    const client1 = await connectWs(`${wsBaseUrl}?matchId=demo&since=1`);
    await waitForCount(client1.messages, 2);
    expect(client1.messages.map((m) => m.seq)).toEqual([2, 3]);

    // Live balls 4 and 5 while connected
    await applyDeliveryTransaction(
      db,
      'demo',
      { batterRuns: 4, extrasType: 'none', extrasRuns: 0, dismissalType: 'none' },
      'simulator'
    );
    await applyDeliveryTransaction(
      db,
      'demo',
      { batterRuns: 2, extrasType: 'none', extrasRuns: 0, dismissalType: 'none' },
      'simulator'
    );
    await dispatcher.flushOnce();
    await waitForCount(client1.messages, 4);
    expect(client1.messages.map((m) => m.seq)).toEqual([2, 3, 4, 5]);

    // Disconnect client1, commit 6, 7, 8 while offline
    client1.ws.close();
    for (let i = 0; i < 3; i++) {
      await applyDeliveryTransaction(
        db,
        'demo',
        { batterRuns: 1, extrasType: 'none', extrasRuns: 0, dismissalType: 'none' },
        'simulator'
      );
    }
    await dispatcher.flushOnce();

    // Reconnect with since=5 -> expects [6, 7, 8], then live 9
    const client2 = await connectWs(`${wsBaseUrl}?matchId=demo&since=5`);
    await waitForCount(client2.messages, 3);
    expect(client2.messages.map((m) => m.seq)).toEqual([6, 7, 8]);

    await applyDeliveryTransaction(
      db,
      'demo',
      { batterRuns: 6, extrasType: 'none', extrasRuns: 0, dismissalType: 'none' },
      'simulator'
    );
    await dispatcher.flushOnce();
    await waitForCount(client2.messages, 4);
    expect(client2.messages.map((m) => m.seq)).toEqual([6, 7, 8, 9]);

    client2.ws.close();
  });

  it('recovers lost pubsub notifications via high-water reconciliation and fills gaps without duplicates', async () => {
    const client = await connectWs(`${wsBaseUrl}?matchId=demo&since=0`);
    // Wait briefly for subscription to settle into live mode
    await new Promise((r) => setTimeout(r, 50));

    // Commit ball 1 WITHOUT flushing outbox (simulating dropped Redis notification)
    const res1 = await applyDeliveryTransaction(
      db,
      'demo',
      { batterRuns: 1, extrasType: 'none', extrasRuns: 0, dismissalType: 'none' },
      'simulator'
    );

    // Reconcile recovers ball 1
    await hub.reconcileHighWater();
    await waitForCount(client.messages, 1);
    expect(client.messages.map((m) => m.seq)).toEqual([1]);

    // Duplicate publish of ball 1 is ignored
    await pubsub.publish('match:demo', JSON.stringify(res1.ball));
    await new Promise((r) => setTimeout(r, 50));
    expect(client.messages).toHaveLength(1);

    // Commit ball 2 & 3, publish ONLY ball 3 -> gap recovery fetches ball 2 before ball 3
    await applyDeliveryTransaction(
      db,
      'demo',
      { batterRuns: 2, extrasType: 'none', extrasRuns: 0, dismissalType: 'none' },
      'simulator'
    );
    const res3 = await applyDeliveryTransaction(
      db,
      'demo',
      { batterRuns: 4, extrasType: 'none', extrasRuns: 0, dismissalType: 'none' },
      'simulator'
    );
    await pubsub.publish('match:demo', JSON.stringify(res3.ball));
    await waitForCount(client.messages, 3);
    expect(client.messages.map((m) => m.seq)).toEqual([1, 2, 3]);

    client.ws.close();
  });
});
