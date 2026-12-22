import { createApp } from './app.js';
import { createPgPool } from './db/client.js';
import { runMigrations } from './db/migrate.js';
import { bootstrapAdmin, seedDemoMatch } from './db/seed.js';

const port = Number(process.env.PORT ?? 3001);
const databaseUrl = process.env.DATABASE_URL;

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

  const app = createApp({ db });

  app.listen(port, () => {
    console.log(`[krikbuzz-api] listening on http://localhost:${port}`);
  });
}

main().catch((err) => {
  console.error('[krikbuzz-api] fatal startup error:', err);
  process.exit(1);
});
