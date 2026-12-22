import { createPgPool } from './client.js';
import { runMigrations } from './migrate.js';
import { bootstrapAdmin, seedDemoMatch } from './seed.js';

async function main() {
  const url = process.env.MIGRATION_DATABASE_URL ?? process.env.DATABASE_URL;
  if (!url) {
    throw new Error('DATABASE_URL or MIGRATION_DATABASE_URL is required');
  }

  const db = createPgPool(url);
  try {
    const applied = await runMigrations(db);
    console.log('[db:migrate] applied:', applied.length ? applied.join(', ') : 'none (up to date)');
    const demo = await seedDemoMatch(db);
    console.log('[db:migrate] seeded match:', demo.matchId, 'round:', demo.roundId);
    if (process.env.BOOTSTRAP_ADMIN_EMAIL && process.env.BOOTSTRAP_ADMIN_PASSWORD) {
      const adminId = await bootstrapAdmin(
        db,
        process.env.BOOTSTRAP_ADMIN_EMAIL,
        process.env.BOOTSTRAP_ADMIN_PASSWORD
      );
      console.log('[db:migrate] admin bootstrapped:', adminId);
    }
  } finally {
    await db.close();
  }
}

main().catch((err) => {
  console.error('[db:migrate] failed:', err);
  process.exit(1);
});
