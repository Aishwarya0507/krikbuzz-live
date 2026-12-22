import { randomUUID } from 'node:crypto';
import type { SimulateDeliveryRequest } from '@krikbuzz/shared';
import type { DbPool } from '../db/types.js';
import { applyDeliveryTransaction } from './scoringPipeline.js';

export function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function generateRealisticDelivery(rng: () => number): SimulateDeliveryRequest {
  const roll = rng();

  if (roll < 0.05) {
    return { batterRuns: 0, extrasType: 'wide', extrasRuns: 1, dismissalType: 'none' };
  }
  if (roll < 0.07) {
    return { batterRuns: 1, extrasType: 'no_ball', extrasRuns: 1, dismissalType: 'none' };
  }
  if (roll < 0.12) {
    const dismissals = ['bowled', 'caught', 'lbw', 'run_out'] as const;
    const dismissalType = dismissals[Math.floor(rng() * dismissals.length)]!;
    return { batterRuns: 0, extrasType: 'none', extrasRuns: 0, dismissalType };
  }
  if (roll < 0.38) {
    return { batterRuns: 0, extrasType: 'none', extrasRuns: 0, dismissalType: 'none' };
  }
  if (roll < 0.68) {
    return { batterRuns: 1, extrasType: 'none', extrasRuns: 0, dismissalType: 'none' };
  }
  if (roll < 0.80) {
    return { batterRuns: 2, extrasType: 'none', extrasRuns: 0, dismissalType: 'none' };
  }
  if (roll < 0.93) {
    return { batterRuns: 4, extrasType: 'none', extrasRuns: 0, dismissalType: 'none' };
  }
  return { batterRuns: 6, extrasType: 'none', extrasRuns: 0, dismissalType: 'none' };
}

export async function tryAcquireLease(
  db: DbPool,
  matchId: string,
  workerId: string,
  leaseMs: number
): Promise<boolean> {
  const expiresAt = new Date(Date.now() + leaseMs).toISOString();
  const res = await db.query<{ id: string }>(
    `UPDATE matches
     SET lease_owner = $2,
         lease_expires_at = $3
     WHERE id = $1
       AND (lease_owner IS NULL OR lease_owner = $2 OR lease_expires_at < NOW())
     RETURNING id`,
    [matchId, workerId, expiresAt]
  );
  return res.rowCount > 0;
}

export class SimulatorRunner {
  private readonly workerId: string;
  private readonly matchId: string;
  private readonly intervalMs: number;
  private readonly leaseMs: number;
  private readonly rng: () => number;
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    private readonly db: DbPool,
    options?: {
      matchId?: string;
      intervalMs?: number;
      leaseMs?: number;
      seed?: number;
      workerId?: string;
    }
  ) {
    this.workerId = options?.workerId ?? `sim_${randomUUID()}`;
    this.matchId = options?.matchId ?? (process.env.DEMO_MATCH_ID ?? 'demo');
    this.intervalMs = options?.intervalMs ?? Number(process.env.SIMULATOR_INTERVAL_MS ?? 2000);
    this.leaseMs = options?.leaseMs ?? Math.max(this.intervalMs * 3, 6000);
    this.rng = createSeededRng(options?.seed ?? Number(process.env.SIMULATOR_SEED ?? 42));
  }

  async tickOnce(): Promise<boolean> {
    const acquired = await tryAcquireLease(this.db, this.matchId, this.workerId, this.leaseMs);
    if (!acquired) return false;

    const delivery = generateRealisticDelivery(this.rng);
    await applyDeliveryTransaction(this.db, this.matchId, delivery, 'simulator');
    return true;
  }

  start(): void {
    if (this.running) return;
    this.running = true;

    const scheduleNext = () => {
      if (!this.running) return;
      this.timer = setTimeout(async () => {
        try {
          await this.tickOnce();
        } catch (err) {
          console.error('[simulator] tick error:', err);
        } finally {
          scheduleNext();
        }
      }, this.intervalMs);
    };

    scheduleNext();
  }

  stop(): void {
    this.running = false;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }
}
