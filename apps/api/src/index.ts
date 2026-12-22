import { createServer } from 'node:http';
import { createApp } from './app.js';
import { createPgPool } from './db/client.js';
import { runMigrations } from './db/migrate.js';
import { bootstrapAdmin, seedDemoMatch } from './db/seed.js';
import { OutboxDispatcher } from './realtime/outboxDispatcher.js';
import { createInMemoryPubSub, createRedisPubSub } from './realtime/pubsub.js';
import { WsHub } from './realtime/wsHub.js';
import { SimulatorRunner } from './services/simulator.js';

const port = Number(process.env.PORT ?? 3001);
const databaseUrl = process.env.DATABASE_URL;
const redisUrl = process.env.REDIS_URL;
const processRole = process.env.PROCESS_ROLE ?? 'web';

async function main() {
  const db = databaseUrl ? createPgPool(databaseUrl) : undefined;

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
      throw new Error('DATABASE_URL is required for simulator role');
    }
    const runner = new SimulatorRunner(db);
    runner.start();
    console.log('[krikbuzz-simulator] running exclusive 2s simulation loop');
    return;
  }

  const pubsub = redisUrl ? createRedisPubSub(redisUrl) : createInMemoryPubSub();
  const app = createApp({ db });
  const server = createServer(app);

  let hub: WsHub | null = null;
  let dispatcher: OutboxDispatcher | null = null;

  if (db) {
    hub = new WsHub(server, db, pubsub);
    if (processRole === 'worker' || processRole === 'web') {
      dispatcher = new OutboxDispatcher(db, pubsub);
      dispatcher.start();
    }
  }

  server.listen(port, () => {
    console.log(`[krikbuzz-api] listening on http://localhost:${port} (ws: /ws)`);
  });

  const shutdown = async () => {
    dispatcher?.stop();
    await hub?.close();
    await pubsub.close();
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
