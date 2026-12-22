import type { WsServerMessage } from '@krikbuzz/shared';
import type { DbPool } from '../db/types.js';
import type { PubSubBus } from './pubsub.js';

interface OutboxRow {
  id: string;
  job_type: string;
  payload_json: Record<string, unknown>;
}

const BROADCAST_JOB_TYPES = [
  'ball_broadcast',
  'commentary_broadcast',
  'chat_broadcast',
  'leaderboard_broadcast',
  'innings_summary_broadcast'
];

export class OutboxDispatcher {
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private readonly pollMs: number;

  constructor(
    private readonly db: DbPool,
    private readonly pubsub: PubSubBus,
    options?: { pollMs?: number }
  ) {
    this.pollMs = options?.pollMs ?? Number(process.env.OUTBOX_POLL_MS ?? 50);
  }

  async flushOnce(): Promise<number> {
    const jobs = await this.db.withTransaction(async (tx) => {
      const res = await tx.query<OutboxRow>(
        `SELECT id, job_type, payload_json
         FROM outbox_jobs
         WHERE status = 'pending'
           AND job_type = ANY($1::text[])
           AND next_attempt_at <= NOW()
         ORDER BY created_at ASC
         LIMIT 50
         FOR UPDATE SKIP LOCKED`,
        [BROADCAST_JOB_TYPES]
      );

      if (res.rows.length > 0) {
        const ids = res.rows.map((r) => r.id);
        await tx.query(
          `UPDATE outbox_jobs SET status = 'done' WHERE id = ANY($1::text[])`,
          [ids]
        );
      }

      return res.rows;
    });

    for (const job of jobs) {
      let msg: WsServerMessage | null = null;
      let matchId: string | null = null;

      if (job.job_type === 'ball_broadcast') {
        const ball = job.payload_json.ball as WsServerMessage & { matchId: string };
        msg = ball;
        matchId = ball.matchId;
      } else if (job.job_type === 'commentary_broadcast') {
        const event = job.payload_json.event as WsServerMessage & { matchId: string };
        msg = event;
        matchId = event.matchId;
      } else if (job.job_type === 'chat_broadcast') {
        const event = job.payload_json.event as WsServerMessage & { message: { matchId: string } };
        msg = event;
        matchId = event.message.matchId;
      } else if (job.job_type === 'leaderboard_broadcast') {
        const event = job.payload_json.event as WsServerMessage & { matchId: string };
        msg = event;
        matchId = event.matchId;
      } else if (job.job_type === 'innings_summary_broadcast') {
        const event = job.payload_json.event as WsServerMessage & { matchId: string };
        msg = event;
        matchId = event.matchId;
      }

      if (msg && matchId) {
        await this.pubsub.publish(`match:${matchId}`, JSON.stringify(msg));
      }
    }

    return jobs.length;
  }

  start(): void {
    if (this.running) return;
    this.running = true;

    const loop = () => {
      if (!this.running) return;
      this.timer = setTimeout(async () => {
        try {
          await this.flushOnce();
        } catch (err) {
          console.error('[outbox-dispatcher] flush error:', err);
        } finally {
          loop();
        }
      }, this.pollMs);
    };

    loop();
  }

  stop(): void {
    this.running = false;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }
}
