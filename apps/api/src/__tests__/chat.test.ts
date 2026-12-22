import { createServer, type Server as HttpServer } from 'node:http';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import type { WsServerMessage } from '@krikbuzz/shared';
import type { AiProvider, StructuredGenerateParams } from '../ai/provider.js';
import { createApp } from '../app.js';
import { seedDemoMatch } from '../db/seed.js';
import type { DbPool } from '../db/types.js';
import { OutboxDispatcher } from '../realtime/outboxDispatcher.js';
import { createInMemoryPubSub } from '../realtime/pubsub.js';
import { WsHub } from '../realtime/wsHub.js';
import type { RateLimiter } from '../services/rateLimiter.js';
import { createTestDb } from './helpers/testDb.js';

describe('Module 09 — Fan Chat, Rate Limiting & AI Moderation', () => {
  let db: DbPool;

  beforeEach(async () => {
    db = await createTestDb();
    await seedDemoMatch(db);
  });

  afterEach(async () => {
    await db.close();
  });

  async function signupFan(app: ReturnType<typeof createApp>, email = 'chatter@example.com') {
    const res = await request(app).post('/api/auth/signup').send({
      email,
      password: 'Password123!',
      name: 'Chatter Fan'
    });
    return res.body.token as string;
  }

  it('publishes clean cricket slang, blocks abuse with HTTP 422, and never leaks rejected messages', async () => {
    const mockModProvider: AiProvider = {
      name: 'mock-gemini',
      async generateJson<T>(params: StructuredGenerateParams) {
        const lower = params.prompt.toLowerCase();
        const isAbusive =
          lower.includes('idiot') ||
          lower.includes('chutiya') ||
          lower.includes('you are trash');
        return {
          data: {
            allowed: !isAbusive,
            category: isAbusive ? 'abuse' : 'clean',
            reason: isAbusive ? 'Abusive language detected' : 'clean'
          } as T,
          provider: 'mock-gemini',
          model: params.model
        };
      }
    };

    const app = createApp({ db, aiProvider: mockModProvider, allowLocalModerationFallback: false });
    const token = await signupFan(app);

    // 1. Harmless cricket slang -> 201
    const okRes = await request(app)
      .post('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${token}`)
      .send({ text: 'What a killer yorker! Bowler is on fire!' });
    expect(okRes.status).toBe(201);
    expect(okRes.body.message.text).toContain('killer yorker');

    // 2. English abuse -> 422
    const enAbuse = await request(app)
      .post('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${token}`)
      .send({ text: 'You are an idiot' });
    expect(enAbuse.status).toBe(422);
    expect(enAbuse.body.error.code).toBe('MODERATION_REJECTED');

    // 3. Hinglish abuse -> 422
    const hiAbuse = await request(app)
      .post('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${token}`)
      .send({ text: 'Kya chutiya bowling hai' });
    expect(hiAbuse.status).toBe(422);

    // 4. Quoted abuse -> 422
    const quotedAbuse = await request(app)
      .post('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${token}`)
      .send({ text: 'He said "you are trash"' });
    expect(quotedAbuse.status).toBe(422);

    // Only accepted message appears in GET /chat and outbox
    const historyRes = await request(app).get('/api/matches/demo/chat');
    expect(historyRes.status).toBe(200);
    expect(historyRes.body.messages).toHaveLength(1);

    const outboxRes = await db.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM outbox_jobs WHERE job_type = 'chat_broadcast'`
    );
    expect(Number(outboxRes.rows[0]?.count)).toBe(1);
  });

  it('enforces 5 attempts per 10 seconds rolling limit (including rejected attempts) with HTTP 429', async () => {
    const mockModProvider: AiProvider = {
      name: 'mock-gemini',
      async generateJson<T>(params: StructuredGenerateParams) {
        const isAbusive = params.prompt.toLowerCase().includes('badword');
        return {
          data: {
            allowed: !isAbusive,
            category: isAbusive ? 'abuse' : 'clean',
            reason: isAbusive ? 'Abuse' : 'clean'
          } as T,
          provider: 'mock-gemini',
          model: params.model
        };
      }
    };

    const app = createApp({ db, aiProvider: mockModProvider, allowLocalModerationFallback: false });
    const token = await signupFan(app, 'spammer@example.com');

    // 4 accepted + 1 rejected = 5 attempts
    for (let i = 0; i < 4; i++) {
      const r = await request(app)
        .post('/api/matches/demo/chat')
        .set('Authorization', `Bearer ${token}`)
        .send({ text: `Go team ${i}` });
      expect(r.status).toBe(201);
    }
    const fifth = await request(app)
      .post('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${token}`)
      .send({ text: 'badword' });
    expect(fifth.status).toBe(422);

    // 6th attempt within 10s -> 429 RATE_LIMITED
    const sixth = await request(app)
      .post('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${token}`)
      .send({ text: 'One more message' });
    expect(sixth.status).toBe(429);
    expect(sixth.body.error.code).toBe('RATE_LIMITED');
  });

  it('returns 503 and refuses to publish unreviewed messages when moderation is unavailable', async () => {
    const brokenProvider: AiProvider = {
      name: 'mock-gemini',
      async generateJson() {
        throw new Error('Moderation API down');
      }
    };

    const app = createApp({ db, aiProvider: brokenProvider, allowLocalModerationFallback: false });
    const token = await signupFan(app, 'outage@example.com');

    const res = await request(app)
      .post('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${token}`)
      .send({ text: 'Great match!' });
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('MODERATION_UNAVAILABLE');

    const historyRes = await request(app).get('/api/matches/demo/chat');
    expect(historyRes.body.messages).toHaveLength(0);
  });

  it('delivers accepted chat to two connected WebSocket fans, enforces concurrent limits, and fails closed on rate-limiter outage', async () => {
    const cleanProvider: AiProvider = {
      name: 'mock-gemini',
      async generateJson<T>(params: StructuredGenerateParams) {
        const abusive = params.prompt.toLowerCase().includes('idiot');
        return {
          data: {
            allowed: !abusive,
            category: abusive ? 'abuse' : 'clean',
            reason: abusive ? 'Abuse' : 'clean'
          } as T,
          provider: 'mock-gemini',
          model: params.model
        };
      }
    };

    const pubsub = createInMemoryPubSub();
    const app = createApp({ db, aiProvider: cleanProvider, allowLocalModerationFallback: false });
    const server: HttpServer = createServer(app);
    const hub = new WsHub(server, db, pubsub, { heartbeatMs: 0, reconcileMs: 0 });
    const dispatcher = new OutboxDispatcher(db, pubsub, { pollMs: 10 });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    const baseUrl = `http://127.0.0.1:${port}`;
    const wsUrl = `ws://127.0.0.1:${port}/ws?matchId=demo&since=0`;

    const fan1Token = await signupFan(app, 'fan1_chat@example.com');
    const fan2Token = await signupFan(app, 'fan2_chat@example.com');

    const connectClient = () =>
      new Promise<{ ws: WebSocket; chats: string[] }>((resolve, reject) => {
        const ws = new WebSocket(wsUrl);
        const chats: string[] = [];
        ws.on('message', (raw) => {
          const msg = JSON.parse(raw.toString()) as WsServerMessage;
          if (msg.type === 'chat') chats.push(msg.message.text);
        });
        ws.once('open', () => resolve({ ws, chats }));
        ws.once('error', reject);
      });

    const c1 = await connectClient();
    const c2 = await connectClient();
    await new Promise((r) => setTimeout(r, 50));

    // Fan 1 sends clean message -> both Fan 1 and Fan 2 receive it over WS
    const sendOk = await request(baseUrl)
      .post('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${fan1Token}`)
      .send({ text: 'Massive six over long-on!' });
    expect(sendOk.status).toBe(201);

    // Fan 1 sends abuse -> 422 and NEVER reaches either WS client
    const sendAbuse = await request(baseUrl)
      .post('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${fan1Token}`)
      .send({ text: 'You idiot!' });
    expect(sendAbuse.status).toBe(422);

    await dispatcher.flushOnce();
    await new Promise((r) => setTimeout(r, 80));

    expect(c1.chats).toEqual(['Massive six over long-on!']);
    expect(c2.chats).toEqual(['Massive six over long-on!']);

    // Concurrent burst by Fan 2: 6 simultaneous requests -> 5 succeed (201), 1 gets 429
    const burst = await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        request(baseUrl)
          .post('/api/matches/demo/chat')
          .set('Authorization', `Bearer ${fan2Token}`)
          .send({ text: `Burst ${i}` })
      )
    );
    const burstStatuses = burst.map((r) => r.status).sort();
    expect(burstStatuses).toEqual([201, 201, 201, 201, 201, 429]);

    c1.ws.close();
    c2.ws.close();
    dispatcher.stop();
    await hub.close();
    await pubsub.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));

    // Rate-limiter outage (e.g., Redis down) -> fails closed with 503, never bypasses
    const brokenLimiter: RateLimiter = {
      async consume() {
        throw new Error('Redis connection lost');
      }
    };
    const outageApp = createApp({
      db,
      aiProvider: cleanProvider,
      rateLimiter: brokenLimiter,
      allowLocalModerationFallback: false
    });
    const outageRes = await request(outageApp)
      .post('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${fan1Token}`)
      .send({ text: 'Should not bypass' });
    expect(outageRes.status).toBe(503);
    expect(outageRes.body.error.code).toBe('RATE_LIMITER_UNAVAILABLE');
  });
});
