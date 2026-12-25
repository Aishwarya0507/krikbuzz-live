import { createRequire } from 'node:module';
import type * as WebPushTypes from 'web-push';
import type { DbPool } from '../db/types.js';

const require = createRequire(import.meta.url);
const webpush = require('web-push') as typeof WebPushTypes;

export interface PushSubscriptionTarget {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface WicketPushJobPayload {
  matchId: string;
  roundId: string;
  seq: number;
  dismissedPlayer: string | null;
  dismissalType: string;
  bowler: string;
  scoreAfter: {
    runs: number;
    wickets: number;
    oversDisplay: string;
  };
}

export interface PushNotificationBody {
  title: string;
  body: string;
  tag: string;
  url: string;
}

export interface PushSender {
  send(sub: PushSubscriptionTarget, payload: PushNotificationBody): Promise<void>;
}

export function createWebPushSenderFromEnv(): PushSender | null {
  const publicKey = process.env.VAPID_PUBLIC_KEY?.trim();
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
  const subject = process.env.VAPID_SUBJECT?.trim() ?? 'mailto:ops@krikbuzz.local';

  if (!publicKey || !privateKey || process.env.PUSH_ENABLED !== 'true') {
    return null;
  }

  webpush.setVapidDetails(subject, publicKey, privateKey);

  return {
    async send(sub, payload) {
      await webpush.sendNotification(
        {
          endpoint: sub.endpoint,
          keys: { p256dh: sub.p256dh, auth: sub.auth }
        },
        JSON.stringify(payload)
      );
    }
  };
}

export class WicketPushWorker {
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    private readonly db: DbPool,
    private readonly sender: PushSender | null
  ) {}

  async processNextBatch(limit = 5): Promise<number> {
    const jobs = await this.db.withTransaction(async (tx) => {
      const res = await tx.query<{ id: string; payload_json: WicketPushJobPayload }>(
        `SELECT id, payload_json
         FROM outbox_jobs
         WHERE status = 'pending'
           AND job_type = 'wicket_push'
           AND next_attempt_at <= NOW()
         ORDER BY created_at ASC
         LIMIT $1
         FOR UPDATE SKIP LOCKED`,
        [limit]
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

    if (jobs.length === 0 || !this.sender) {
      return jobs.length;
    }

    const subsRes = await this.db.query<PushSubscriptionTarget>(
      'SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE active = TRUE'
    );
    const subs = subsRes.rows;

    for (const job of jobs) {
      const p = job.payload_json;
      const body: PushNotificationBody = {
        title: `WICKET! ${p.dismissedPlayer ?? 'Batter'} out (${p.dismissalType.replace('_', ' ')})`,
        body: `Bowled by ${p.bowler} · Score ${p.scoreAfter.runs}/${p.scoreAfter.wickets} (${p.scoreAfter.oversDisplay} ov)`,
        tag: `wicket-${p.matchId}-${p.seq}`,
        url: '/'
      };

      for (const sub of subs) {
        try {
          await this.sender.send(sub, body);
        } catch (err: unknown) {
          const statusCode = (err as { statusCode?: number })?.statusCode;
          if (statusCode === 404 || statusCode === 410) {
            await this.db.query(
              'UPDATE push_subscriptions SET active = FALSE WHERE id = $1',
              [sub.id]
            );
          }
        }
      }
    }

    return jobs.length;
  }

  start(pollMs = 500): void {
    if (this.running) return;
    this.running = true;
    const loop = () => {
      if (!this.running) return;
      this.timer = setTimeout(async () => {
        try {
          await this.processNextBatch();
        } catch (err) {
          console.error('[wicket-push-worker] error:', err);
        } finally {
          loop();
        }
      }, pollMs);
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
