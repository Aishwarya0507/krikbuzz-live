import { Pool } from 'pg';
import type { DbClient, DbPool, QueryResult } from './types.js';

export function createPgPool(connectionString: string): DbPool {
  const sslMode = process.env.DATABASE_SSL_MODE ?? 'disable';
  const max = Number(process.env.DATABASE_POOL_MAX ?? 10);

  const pool = new Pool({
    connectionString,
    max,
    ssl: sslMode === 'require' ? { rejectUnauthorized: true } : undefined
  });

  return {
    async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<QueryResult<T>> {
      const result = await pool.query(sql, params);
      return {
        rows: result.rows as T[],
        rowCount: result.rowCount ?? result.rows.length
      };
    },
    async exec(sql: string): Promise<void> {
      await pool.query(sql);
    },
    async withTransaction<T>(fn: (client: DbClient) => Promise<T>): Promise<T> {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const wrapped: DbClient = {
          async query<R = Record<string, unknown>>(sql: string, params: unknown[] = []) {
            const res = await client.query(sql, params);
            return { rows: res.rows as R[], rowCount: res.rowCount ?? res.rows.length };
          },
          async exec(sql: string): Promise<void> {
            await client.query(sql);
          }
        };
        const out = await fn(wrapped);
        await client.query('COMMIT');
        return out;
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    },
    async close(): Promise<void> {
      await pool.end();
    }
  };
}
