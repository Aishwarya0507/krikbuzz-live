import { createServer } from 'node:http';
import { Redis } from 'ioredis';
import { createAiProviderFromEnv } from './ai/provider.js';
import { AiCommentaryWorker } from './ai/commentaryWorker.js';
import { InningsHighlightsWorker } from './ai/highlightsWorker.js';
import { createApp } from './app.js';
import { createPgPool } from './db/client.js';
import { runMigrations } from './db/migrate.js';
import { createPglitePool } from './db/pgliteClient.js';
import { bootstrapAdmin, seedDemoMatch } from './db/seed.js';
import type { DbPool } from './db/types.js';
import { OutboxDispatcher } from './realtime/outboxDispatcher.js';
import { createInMemoryPubSub, createRedisPubSub } from './realtime/pubsub.js';
import { WsHub } from './realtime/wsHub.js';
import {
  InMemorySlidingWindowRateLimiter,
  RedisSlidingWindowRateLimiter
} from './services/rateLimiter.js';
import { createWebPushSenderFromEnv, WicketPushWorker } from './services/pushWorker.js';
import { SimulatorRunner } from './services/simulator.js';

const port = Number(process.env.PORT ?? 3001);
const databaseUrl = process.env.DATABASE_URL;
const redisUrl = process.env.REDIS_URL;
const processRole = process.env.PROCESS_ROLE ?? 'web';
const usePglite = process.env.USE_PGLITE === 'true';

async function main() {
  let db: DbPool | undefined;
  if (usePglite) {
    db = await createPglitePool();
    console.log('[krikbuzz-api] using in-process PGlite preview database');
  } else if (databaseUrl) {
    db = createPgPool(databaseUrl);
  }

  if (db) {
    await runMigrations(db);
    await seedDemoMatch(db);
    if (process.env.BOOTSTRAP_ADMIN_EMAIL && process.env.BOOTSTRAP_ADMIN_PASSWORD) {
      await bootstrapAdmin(
        db,
        process.env.BOOTSTRAP_ADMIN_EMAIL,
        process.env.BOOTSTRAP_ADMIN_PASSWORD
      );
    }
  }

  if (processRole === 'simulator') {
    if (!db) {
      throw new Error('DATABASE_URL or USE_PGLITE=true is required for simulator role');
    }
    const runner = new SimulatorRunner(db);
    runner.start();
    console.log('[krikbuzz-simulator] running exclusive 2s simulation loop');
    return;
  }

  const pubsub = redisUrl ? createRedisPubSub(redisUrl) : createInMemoryPubSub();
  const rateLimitRedis = redisUrl ? new Redis(redisUrl, { maxRetriesPerRequest: 2 }) : null;
  rateLimitRedis?.on('error', (err) => console.error('[redis-ratelimit] error:', err.message));
  const rateLimiter = rateLimitRedis
    ? new RedisSlidingWindowRateLimiter(rateLimitRedis)
    : new InMemorySlidingWindowRateLimiter();
  const aiProvider = createAiProviderFromEnv();
  const app = createApp({ db, aiProvider, rateLimiter });
  const server = createServer(app);

  let hub: WsHub | null = null;
  let dispatcher: OutboxDispatcher | null = null;
  let inlineSimulator: SimulatorRunner | null = null;
  let aiWorker: AiCommentaryWorker | null = null;
  let highlightsWorker: InningsHighlightsWorker | null = null;
  let pushWorker: WicketPushWorker | null = null;

  if (db) {
    hub = new WsHub(server, db, pubsub);
    if (processRole === 'worker' || processRole === 'web') {
      dispatcher = new OutboxDispatcher(db, pubsub);
      dispatcher.start();
    }
    if (processRole === 'worker' || process.env.ENABLE_INLINE_AI_WORKER === 'true') {
      const currentHub = hub;
      aiWorker = new AiCommentaryWorker(db, aiProvider, {
        hasActiveViewers:
          processRole === 'web' && currentHub
            ? () => currentHub.getConnectedCount() > 0
            : undefined
      });
      aiWorker.start();
      highlightsWorker = new InningsHighlightsWorker(db, aiProvider);
      highlightsWorker.start();
      pushWorker = new WicketPushWorker(db, createWebPushSenderFromEnv());
      pushWorker.start();
      console.log('[krikbuzz-api] AI commentary, highlights & push workers enabled');
    }
    if (process.env.ENABLE_INLINE_SIMULATOR === 'true') {
      inlineSimulator = new SimulatorRunner(db);
      inlineSimulator.start();
      console.log('[krikbuzz-api] inline 2s simulator enabled');
    }
  }

  server.listen(port, () => {
    console.log(`[krikbuzz-api] listening on http://localhost:${port} (ws: /ws)`);
  });

  const shutdown = async () => {
    pushWorker?.stop();
    highlightsWorker?.stop();
    aiWorker?.stop();
    inlineSimulator?.stop();
    dispatcher?.stop();
    await hub?.close();
    await pubsub.close();
    await rateLimitRedis?.quit();
    await db?.close();
    server.close();
  };

  process.on('SIGTERM', () => void shutdown());
  process.on('SIGINT', () => void shutdown());
}

main().catch((err) => {
  console.error('[krikbuzz-api] fatal startup error:', err);
  process.exit(1);
});
