import { PGlite } from '@electric-sql/pglite';
import type { DbClient, DbPool, QueryResult } from '../../db/types.js';
import { runMigrations } from '../../db/migrate.js';

export async function createTestDb(): Promise<DbPool> {
  const pg = new PGlite();

  const pool: DbPool = {
    async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<QueryResult<T>> {
      const res = await pg.query<T>(sql, params);
      return { rows: res.rows, rowCount: res.affectedRows ?? res.rows.length };
    },
    async exec(sql: string): Promise<void> {
      await pg.exec(sql);
    },
    async withTransaction<T>(fn: (client: DbClient) => Promise<T>): Promise<T> {
      await pg.exec('BEGIN');
      try {
        const out = await fn(pool);
        await pg.exec('COMMIT');
        return out;
      } catch (err) {
        await pg.exec('ROLLBACK');
        throw err;
      }
    },
    async close(): Promise<void> {
      await pg.close();
    }
  };

  await runMigrations(pool);
  return pool;
}
