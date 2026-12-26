import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { BallEvent, WsServerMessage } from '@krikbuzz/shared';
import type { DbPool } from '../db/types.js';
import type { AiProvider } from './provider.js';

export const CommentaryOutputSchema = z.object({
  commentary: z.string().trim().min(8).max(240),
  citedFacts: z.array(z.string().min(1)).min(1).max(6)
});
export type CommentaryOutput = z.infer<typeof CommentaryOutputSchema>;

export interface CommentaryJobPayload {
  ballId: string;
  matchId: string;
  roundId: string;
  seq: number;
  ball: BallEvent;
  matchConditions: {
    title: string;
    venue: string;
    pitchConditions: string;
    weatherConditions: string;
    timeContext: string;
    phase: string;
  };
  batterStats?: {
    name: string;
    runs: number;
    balls: number;
    fours: number;
    sixes: number;
  };
  bowlerStats?: {
    name: string;
    legalBalls: number;
    runsConceded: number;
    wickets: number;
  };
  matchSituation: {
    innings: number;
    runs: number;
    wickets: number;
    oversDisplay: string;
    runRate: string;
    target: number | null;
    runsNeeded: number | null;
    ballsRemaining: number;
  };
}

const HALLUCINATION_PATTERNS = [
  /\b\d{2,3}\s?(?:km\/h|kmph|kph|mph)\b/i,
  /\bcareer\s+average\b/i,
  /\btest\s+match\b/i,
  /\bworld\s+cup\b/i
];

export function validateCommentaryOutput(
  raw: unknown,
  packet: CommentaryJobPayload
): CommentaryOutput {
  const parsed = CommentaryOutputSchema.parse(raw);

  for (const pattern of HALLUCINATION_PATTERNS) {
    if (pattern.test(parsed.commentary)) {
      throw new Error(`Commentary failed factuality check: matched ${pattern.source}`);
    }
  }

  const lower = parsed.commentary.toLowerCase();
  const strikerLast = packet.ball.striker.split(' ').pop()?.toLowerCase() ?? '';
  const bowlerLast = packet.ball.bowler.split(' ').pop()?.toLowerCase() ?? '';
  const mentionsPlayer =
    (strikerLast && lower.includes(strikerLast)) ||
    (bowlerLast && lower.includes(bowlerLast));

  if (!mentionsPlayer) {
    throw new Error('Commentary must reference the active striker or bowler');
  }

  return parsed;
}

export function buildFallbackCommentary(packet: CommentaryJobPayload): string {
  const { ball, matchSituation } = packet;
  if (ball.dismissalType !== 'none') {
    return `Basic summary: ${ball.bowler} dismisses ${ball.dismissedPlayer ?? ball.striker} (${ball.dismissalType.replace('_', ' ')}). Score ${matchSituation.runs}/${matchSituation.wickets} (${matchSituation.oversDisplay}).`;
  }
  if (ball.extrasType !== 'none') {
    return `Basic summary: ${ball.extrasType.replace('_', ' ')} by ${ball.bowler}, ${ball.batterRuns + ball.extrasRuns} run(s) added. Score ${matchSituation.runs}/${matchSituation.wickets}.`;
  }
  if (ball.batterRuns === 4 || ball.batterRuns === 6) {
    return `Basic summary: ${ball.striker} hits ${ball.batterRuns} off ${ball.bowler}. Score ${matchSituation.runs}/${matchSituation.wickets} (${matchSituation.oversDisplay}).`;
  }
  return `Basic summary: ${ball.striker} scores ${ball.batterRuns} run(s) off ${ball.bowler}. Score ${matchSituation.runs}/${matchSituation.wickets} (${matchSituation.oversDisplay}).`;
}

const COMMENTARY_JSON_SCHEMA = {
  type: 'object',
  properties: {
    commentary: {
      type: 'string',
      description: 'Concise 1-2 sentence live cricket commentary grounded strictly in the provided facts.'
    },
    citedFacts: {
      type: 'array',
      items: { type: 'string' },
      description: 'Short labels of the provided facts used (e.g., batter_runs, pitch_conditions, bowler_spell).'
    }
  },
  required: ['commentary', 'citedFacts']
};

export class AiCommentaryWorker {
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private cooldownUntil = 0;
  private readonly maxRetries: number;
  private readonly model: string;
  private readonly hasActiveViewers?: () => boolean;

  constructor(
    private readonly db: DbPool,
    private readonly provider: AiProvider | null,
    options?: {
      maxRetries?: number;
      model?: string;
      pollMs?: number;
      hasActiveViewers?: () => boolean;
    }
  ) {
    this.maxRetries = options?.maxRetries ?? Number(process.env.AI_MAX_RETRIES ?? 1);
    this.model =
      options?.model ??
      process.env.AI_COMMENTARY_MODEL ??
      process.env.GEMINI_MODEL ??
      'gemini-3.5-flash';
    this.hasActiveViewers = options?.hasActiveViewers;
  }

  async processNextBatch(limit = 5): Promise<number> {
    const jobs = await this.db.withTransaction(async (tx) => {
      const res = await tx.query<{
        id: string;
        payload_json: CommentaryJobPayload;
        attempts: number;
      }>(
        `SELECT id, payload_json, attempts
         FROM outbox_jobs
         WHERE status = 'pending'
           AND job_type = 'ai_commentary'
           AND next_attempt_at <= NOW()
         ORDER BY created_at ASC
         LIMIT $1
         FOR UPDATE SKIP LOCKED`,
        [limit]
      );

      if (res.rows.length > 0) {
        const ids = res.rows.map((r) => r.id);
        await tx.query(
          `UPDATE outbox_jobs SET status = 'processing', attempts = attempts + 1 WHERE id = ANY($1::text[])`,
          [ids]
        );
      }

      return res.rows;
    });

    await Promise.allSettled(
      jobs.map((job) => this.handleJob(job.id, job.payload_json, job.attempts + 1))
    );

    return jobs.length;
  }

  private async handleJob(
    jobId: string,
    packet: CommentaryJobPayload,
    attempt: number
  ): Promise<void> {
    if (
      !this.provider ||
      Date.now() < this.cooldownUntil ||
      (this.hasActiveViewers && !this.hasActiveViewers())
    ) {
      await this.saveCommentaryAndBroadcast(
        jobId,
        packet,
        buildFallbackCommentary(packet),
        'fallback',
        'none',
        'none'
      );
      return;
    }

    const candidateModels = [...new Set([this.model, 'gemini-2.5-flash'])];

    try {
      const systemInstruction =
        'You are a cricket commentator. Write 1-2 crisp sentences of live commentary using ONLY the provided JSON fact packet (ball outcome, match conditions: venue/pitch/weather/phase, batter/bowler stats, and match situation). NEVER invent ball speeds, shot directions, crowd reactions, or unprovided career stats.';

      const prompt = `Generate grounded commentary for this delivery:\n${JSON.stringify(packet)}`;

      let lastErr: unknown;
      for (const model of candidateModels) {
        try {
          const result = await this.provider.generateJson<unknown>({
            model,
            systemInstruction,
            prompt,
            jsonSchema: COMMENTARY_JSON_SCHEMA,
            timeoutMs: 2500
          });

          const validated = validateCommentaryOutput(result.data, packet);
          await this.saveCommentaryAndBroadcast(
            jobId,
            packet,
            validated.commentary,
            'ready',
            result.provider,
            result.model
          );
          return;
        } catch (err) {
          lastErr = err;
          const msg = err instanceof Error ? err.message : String(err);
          if (/429|quota|RESOURCE_EXHAUSTED/i.test(msg)) {
            this.cooldownUntil = Date.now() + 30_000;
            break;
          }
        }
      }
      throw lastErr;
    } catch {
      if (attempt < this.maxRetries) {
        const backoffSec = Math.min(2 ** attempt, 16);
        await this.db.query(
          `UPDATE outbox_jobs
           SET status = 'pending',
               next_attempt_at = NOW() + ($2 || ' seconds')::interval
           WHERE id = $1`,
          [jobId, String(backoffSec)]
        );
        return;
      }

      await this.saveCommentaryAndBroadcast(
        jobId,
        packet,
        buildFallbackCommentary(packet),
        'fallback',
        this.provider.name,
        this.model
      );
    }
  }

  private async saveCommentaryAndBroadcast(
    jobId: string,
    packet: CommentaryJobPayload,
    text: string,
    status: 'ready' | 'fallback',
    provider: string,
    model: string
  ): Promise<void> {
    const event: WsServerMessage = {
      type: 'commentary',
      matchId: packet.matchId,
      ballSeq: packet.seq,
      text,
      status
    };

    await this.db.withTransaction(async (tx) => {
      await tx.query(
        `UPDATE ball_commentary
         SET text = $2, status = $3, provider = $4, model = $5, updated_at = NOW()
         WHERE ball_id = $1`,
        [packet.ballId, text, status, provider, model]
      );

      await tx.query(`UPDATE outbox_jobs SET status = 'done' WHERE id = $1`, [jobId]);

      await tx.query(
        `INSERT INTO outbox_jobs (id, job_key, job_type, payload_json)
         VALUES ($1, $2, 'commentary_broadcast', $3::jsonb)
         ON CONFLICT (job_key) DO NOTHING`,
        [
          randomUUID(),
          `commentary_broadcast:${packet.matchId}:${packet.seq}`,
          JSON.stringify({ event })
        ]
      );
    });
  }

  start(pollMs = 200): void {
    if (this.running) return;
    this.running = true;

    const loop = () => {
      if (!this.running) return;
      this.timer = setTimeout(async () => {
        try {
          await this.processNextBatch();
        } catch (err) {
          console.error('[ai-commentary-worker] error:', err);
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
