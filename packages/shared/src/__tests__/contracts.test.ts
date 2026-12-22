import { describe, expect, it } from 'vitest';
import {
  AskResponseSchema,
  AuthResponseSchema,
  BallEventSchema,
  CreatePredictionRequestSchema,
  HealthResponseSchema,
  SignupRequestSchema,
  SimulateDeliveryRequestSchema,
  WsServerMessageSchema
} from '../contracts.js';

describe('Krikbuzz Live Shared Contracts', () => {
  it('validates GET /api/health response', () => {
    expect(HealthResponseSchema.parse({ status: 'ok' })).toEqual({ status: 'ok' });
    expect(HealthResponseSchema.safeParse({ status: 'healthy' }).success).toBe(false);
  });

  it('validates signup and auth response contracts', () => {
    const signup = SignupRequestSchema.parse({
      email: 'fan@example.com',
      password: 'password123',
      name: 'Cricket Fan'
    });
    expect(signup.email).toBe('fan@example.com');

    const authRes = AuthResponseSchema.parse({
      token: 'jwt-token-here',
      user: {
        id: 'u_1',
        email: 'fan@example.com',
        name: 'Cricket Fan',
        role: 'fan'
      }
    });
    expect(authRes.user.role).toBe('fan');
  });

  it('restricts prediction buckets to exact contract values', () => {
    expect(
      CreatePredictionRequestSchema.parse({ innings: 1, over: 3, bucket: '6-10' }).bucket
    ).toBe('6-10');
    expect(
      CreatePredictionRequestSchema.safeParse({ innings: 1, over: 3, bucket: '10-15' }).success
    ).toBe(false);
  });

  it('validates ball events and commentary WS messages without advancing seq on commentary', () => {
    const ball = BallEventSchema.parse({
      type: 'ball',
      matchId: 'demo',
      roundId: 'round_1',
      seq: 12,
      innings: 1,
      over: 2,
      ballInOver: 6,
      striker: 'Aarav Rao',
      nonStriker: 'Vikram Sen',
      bowler: 'Kabir Das',
      batterRuns: 4,
      extrasType: 'none',
      extrasRuns: 0,
      isLegal: true,
      dismissalType: 'none',
      dismissedPlayer: null,
      scoreAfter: {
        runs: 18,
        wickets: 0,
        legalBalls: 12,
        oversDisplay: '2.0',
        runRate: '9.00',
        target: null
      },
      createdAt: '2026-12-22T12:30:00.000Z'
    });
    expect(WsServerMessageSchema.parse(ball).type).toBe('ball');

    const commentary = WsServerMessageSchema.parse({
      type: 'commentary',
      matchId: 'demo',
      ballSeq: 12,
      text: 'Driven cleanly through the covers for four.',
      status: 'ready'
    });
    expect(commentary.type).toBe('commentary');
  });

  it('validates simulate and ask contracts', () => {
    const sim = SimulateDeliveryRequestSchema.parse({
      batterRuns: 1,
      extrasType: 'wide',
      extrasRuns: 1
    });
    expect(sim.dismissalType).toBe('none');

    const ask = AskResponseSchema.parse({
      answer: 'Aarav Rao leads with 42 runs.',
      asOfSeq: 25,
      grounded: true,
      evidence: [{ factId: 'top_scorer', label: 'Top Scorer', value: 'Aarav Rao (42)' }]
    });
    expect(ask.asOfSeq).toBe(25);
  });
});
