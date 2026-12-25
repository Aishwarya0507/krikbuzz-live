import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { WsServerMessage } from '@krikbuzz/shared';
import type { DbPool } from '../db/types.js';
import type { AiProvider } from './provider.js';

const HighlightsOutputSchema = z.object({
  highlights: z.array(z.string().trim().min(10).max(200)).length(3)
});

const HIGHLIGHTS_JSON_SCHEMA = {
  type: 'object',
  properties: {
    highlights: {
      type: 'array',
      items: { type: 'string' },
      minItems: 3,
      maxItems: 3
    }
  },
  required: ['highlights']
};

interface HighlightsJobPayload {
  matchId: string;
  roundId: string;
  inningsNumber: 1 | 2;
}

export class InningsHighlightsWorker {
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private readonly model: string;

  constructor(
    private readonly db: DbPool,
    private readonly provider: AiProvider | null
  ) {
    this.model =
      process.env.AI_SUMMARY_MODEL ?? process.env.GEMINI_MODEL ?? 'gemini-3.5-flash-lite';
  }

  async processNextBatch(limit = 3): Promise<number> {
    const jobs = await this.db.withTransaction(async (tx) => {
      const res = await tx.query<{ id: string; payload_json: HighlightsJobPayload }>(
        `SELECT id, payload_json
         FROM outbox_jobs
         WHERE status = 'pending'
           AND job_type = 'innings_highlights'
           AND next_attempt_at <= NOW()
         ORDER BY created_at ASC
         LIMIT $1
         FOR UPDATE SKIP LOCKED`,
        [limit]
      );
      if (res.rows.length > 0) {
        const ids = res.rows.map((r) => r.id);
        await tx.query(
          `UPDATE outbox_jobs SET status = 'processing' WHERE id = ANY($1::text[])`,
          [ids]
        );
      }
      return res.rows;
    });

    for (const job of jobs) {
      await this.generateForInnings(job.id, job.payload_json);
    }
    return jobs.length;
  }

  private async generateForInnings(
    jobId: string,
    payload: HighlightsJobPayload
  ): Promise<void> {
    const innRes = await this.db.query<{
      batting_team: string;
      runs: number;
      wickets: number;
      legal_balls: number;
    }>(
      `SELECT batting_team, runs, wickets, legal_balls
       FROM innings WHERE round_id = $1 AND innings_number = $2`,
      [payload.roundId, payload.inningsNumber]
    );
    const inn = innRes.rows[0];
    if (!inn) {
      await this.db.query(`UPDATE outbox_jobs SET status = 'done' WHERE id = $1`, [jobId]);
      return;
    }

    const topBatterRes = await this.db.query<{ striker: string; runs: string }>(
      `SELECT striker, SUM(batter_runs)::text AS runs
       FROM balls WHERE round_id = $1 AND innings_number = $2
       GROUP BY striker ORDER BY SUM(batter_runs) DESC LIMIT 1`,
      [payload.roundId, payload.inningsNumber]
    );
    const topBowlerRes = await this.db.query<{ bowler: string; wickets: string }>(
      `SELECT bowler, SUM(CASE WHEN dismissal_type NOT IN ('none', 'run_out') THEN 1 ELSE 0 END)::text AS wickets
       FROM balls WHERE round_id = $1 AND innings_number = $2
       GROUP BY bowler ORDER BY 2 DESC LIMIT 1`,
      [payload.roundId, payload.inningsNumber]
    );
    const boundaryRes = await this.db.query<{ fours: string; sixes: string }>(
      `SELECT SUM(CASE WHEN batter_runs = 4 THEN 1 ELSE 0 END)::text AS fours,
              SUM(CASE WHEN batter_runs = 6 THEN 1 ELSE 0 END)::text AS sixes
       FROM balls WHERE round_id = $1 AND innings_number = $2`,
      [payload.roundId, payload.inningsNumber]
    );

    const topBatter = topBatterRes.rows[0];
    const topBowler = topBowlerRes.rows[0];
    const boundaries = boundaryRes.rows[0];

    const fallbackHighlights = [
      `${inn.batting_team} finished Innings ${payload.inningsNumber} at ${inn.runs}/${inn.wickets} in ${Math.floor(inn.legal_balls / 6)}.${inn.legal_balls % 6} overs.`,
      topBatter
        ? `${topBatter.striker} top-scored with ${topBatter.runs} runs.`
        : 'All batters contributed to the innings total.',
      `Boundary count: ${boundaries?.fours ?? 0} fours and ${boundaries?.sixes ?? 0} sixes${topBowler && Number(topBowler.wickets) > 0 ? `; ${topBowler.bowler} led with ${topBowler.wickets} wicket(s)` : ''}.`
    ];

    let finalHighlights = fallbackHighlights;
    let providerName = 'deterministic';
    let modelName = 'fallback';

    if (this.provider) {
      try {
        const res = await this.provider.generateJson<{ highlights: string[] }>({
          model: this.model,
          systemInstruction:
            'Write exactly 3 distinct, concise innings highlights using ONLY the provided verified facts. Do not invent any statistics.',
          prompt: JSON.stringify({
            innings: payload.inningsNumber,
            team: inn.batting_team,
            score: `${inn.runs}/${inn.wickets}`,
            topBatter,
            topBowler,
            boundaries
          }),
          jsonSchema: HIGHLIGHTS_JSON_SCHEMA,
          timeoutMs: 6000
        });
        const validated = HighlightsOutputSchema.parse(res.data);
        finalHighlights = validated.highlights;
        providerName = res.provider;
        modelName = res.model;
      } catch {
        // Use grounded deterministic fallback
      }
    }

    const event: WsServerMessage = {
      type: 'innings_summary',
      matchId: payload.matchId,
      roundId: payload.roundId,
      innings: payload.inningsNumber,
      highlights: finalHighlights
    };

    await this.db.withTransaction(async (tx) => {
      await tx.query(
        `INSERT INTO innings_highlights (id, round_id, innings_number, highlights_json, provider, model, status)
         VALUES ($1, $2, $3, $4::jsonb, $5, $6, 'ready')
         ON CONFLICT (round_id, innings_number) DO UPDATE
         SET highlights_json = EXCLUDED.highlights_json, status = 'ready'`,
        [
          randomUUID(),
          payload.roundId,
          payload.inningsNumber,
          JSON.stringify(finalHighlights),
          providerName,
          modelName
        ]
      );

      await tx.query(`UPDATE outbox_jobs SET status = 'done' WHERE id = $1`, [jobId]);

      await tx.query(
        `INSERT INTO outbox_jobs (id, job_key, job_type, payload_json)
         VALUES ($1, $2, 'innings_summary_broadcast', $3::jsonb)
         ON CONFLICT (job_key) DO NOTHING`,
        [
          randomUUID(),
          `innings_summary_broadcast:${payload.roundId}:${payload.inningsNumber}`,
          JSON.stringify({ event })
        ]
      );
    });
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
          console.error('[innings-highlights-worker] error:', err);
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
