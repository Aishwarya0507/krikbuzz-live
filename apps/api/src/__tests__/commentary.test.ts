import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AiCommentaryWorker, validateCommentaryOutput } from '../ai/commentaryWorker.js';
import type { AiProvider, StructuredGenerateParams } from '../ai/provider.js';
import { seedDemoMatch } from '../db/seed.js';
import type { DbPool } from '../db/types.js';
import { applyDeliveryTransaction } from '../services/scoringPipeline.js';
import { createTestDb } from './helpers/testDb.js';

describe('Module 07 — AI Service & Grounded Ball Commentary', () => {
  let db: DbPool;

  beforeEach(async () => {
    db = await createTestDb();
    await seedDemoMatch(db);
  });

  afterEach(async () => {
    await db.close();
  });

  it('generates grounded commentary from stored conditions & stats and queues broadcast', async () => {
    let capturedPrompt = '';
    const mockProvider: AiProvider = {
      name: 'mock-gemini',
      async generateJson<T>(params: StructuredGenerateParams) {
        capturedPrompt = params.prompt;
        return {
          data: {
            commentary: 'Rohit Sharma guides Shaheen Afridi for four on the flat Wankhede Stadium deck.',
            citedFacts: ['batter_runs', 'venue', 'pitch_conditions']
          } as T,
          provider: 'mock-gemini',
          model: params.model
        };
      }
    };

    const res = await applyDeliveryTransaction(
      db,
      'demo',
      { batterRuns: 4, extrasType: 'none', extrasRuns: 0, dismissalType: 'none' },
      'simulator'
    );
    expect(res.ball.seq).toBe(1);

    const worker = new AiCommentaryWorker(db, mockProvider);
    const processed = await worker.processNextBatch();
    expect(processed).toBe(1);
    expect(capturedPrompt).toContain('Wankhede Stadium');
    expect(capturedPrompt).toContain('Powerplay');

    const commRes = await db.query<{ text: string; status: string; provider: string }>(
      'SELECT text, status, provider FROM ball_commentary WHERE seq = 1'
    );
    expect(commRes.rows[0]?.status).toBe('ready');
    expect(commRes.rows[0]?.provider).toBe('mock-gemini');
    expect(commRes.rows[0]?.text).toContain('Rohit Sharma');

    // Matches last_seq must remain 1 (commentary never advances ball seq)
    const matchRes = await db.query<{ last_seq: number }>('SELECT last_seq FROM matches WHERE id = $1', ['demo']);
    expect(matchRes.rows[0]?.last_seq).toBe(1);

    const broadcastRes = await db.query<{ job_type: string }>(
      `SELECT job_type FROM outbox_jobs WHERE job_type = 'commentary_broadcast'`
    );
    expect(broadcastRes.rows).toHaveLength(1);
  });

  it('rejects hallucinated speeds/career stats and falls back cleanly after retries', async () => {
    const hallucinatingProvider: AiProvider = {
      name: 'mock-gemini',
      async generateJson<T>(params: StructuredGenerateParams) {
        return {
          data: {
            commentary: 'Rohit Sharma slams a 148 km/h delivery to improve his career average!',
            citedFacts: ['speed']
          } as T,
          provider: 'mock-gemini',
          model: params.model
        };
      }
    };

    const res = await applyDeliveryTransaction(
      db,
      'demo',
      { batterRuns: 6, extrasType: 'none', extrasRuns: 0, dismissalType: 'none' },
      'simulator'
    );

    expect(() =>
      validateCommentaryOutput(
        { commentary: 'Rohit Sharma hits a 148 km/h ball!', citedFacts: ['speed'] },
        {
          ballId: 'b1',
          matchId: 'demo',
          roundId: 'round_demo_1',
          seq: res.ball.seq,
          ball: res.ball,
          matchConditions: {
            title: 'Demo',
            venue: 'Aurora Stadium',
            pitchConditions: 'Flat',
            weatherConditions: 'Clear',
            timeContext: 'Night',
            phase: 'Powerplay'
          },
          matchSituation: {
            innings: 1,
            runs: 6,
            wickets: 0,
            oversDisplay: '0.1',
            runRate: '36.00',
            target: null,
            runsNeeded: null,
            ballsRemaining: 119
          }
        }
      )
    ).toThrow(/factuality check/i);

    const worker = new AiCommentaryWorker(db, hallucinatingProvider, { maxRetries: 1 });
    await worker.processNextBatch();

    const commRes = await db.query<{ text: string; status: string }>(
      'SELECT text, status FROM ball_commentary WHERE seq = 1'
    );
    expect(commRes.rows[0]?.status).toBe('fallback');
    expect(commRes.rows[0]?.text).toContain('Basic summary:');
  });

  it('isolates scoring from AI timeouts', async () => {
    const failingProvider: AiProvider = {
      name: 'mock-gemini',
      async generateJson() {
        throw new Error('Gemini request timed out after 8000ms');
      }
    };

    // Scoring succeeds immediately regardless of AI provider state
    const r1 = await applyDeliveryTransaction(
      db,
      'demo',
      { batterRuns: 1, extrasType: 'none', extrasRuns: 0, dismissalType: 'none' },
      'simulator'
    );
    expect(r1.ball.seq).toBe(1);

    const worker = new AiCommentaryWorker(db, failingProvider, { maxRetries: 1 });
    await worker.processNextBatch();

    const commRes = await db.query<{ status: string }>('SELECT status FROM ball_commentary WHERE seq = 1');
    expect(commRes.rows[0]?.status).toBe('fallback');
  });
});
