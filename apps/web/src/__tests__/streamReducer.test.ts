import { describe, expect, it } from 'vitest';
import type { BallEvent } from '@krikbuzz/shared';
import {
  applyBallToStream,
  applyCommentaryToStream,
  formatBallChip,
  type StreamState
} from '../lib/streamReducer.js';

function makeBall(seq: number, overrides: Partial<BallEvent> = {}): BallEvent {
  return {
    type: 'ball',
    matchId: 'demo',
    roundId: 'round_demo_1',
    seq,
    innings: 1,
    over: 1,
    ballInOver: ((seq - 1) % 6) + 1,
    striker: 'Aarav Rao',
    nonStriker: 'Vikram Sen',
    bowler: 'Kabir Das',
    batterRuns: 1,
    extrasType: 'none',
    extrasRuns: 0,
    isLegal: true,
    dismissalType: 'none',
    dismissedPlayer: null,
    scoreAfter: {
      runs: seq,
      wickets: 0,
      legalBalls: seq,
      oversDisplay: `0.${seq % 6}`,
      runRate: '6.00',
      target: null
    },
    createdAt: '2026-12-22T12:00:00.000Z',
    ...overrides
  };
}

describe('Module 05 — Web Stream Reducer & Reconnect Receipt', () => {
  it('advances cursor strictly on contiguous balls, suppresses duplicates, and detects gaps', () => {
    let state: StreamState = {
      match: null,
      balls: [],
      lastAppliedSeq: 0,
      reconnectReceipt: null
    };

    const r1 = applyBallToStream(state, makeBall(1));
    expect(r1.kind).toBe('applied');
    if (r1.kind === 'applied') state = r1.state;
    expect(state.lastAppliedSeq).toBe(1);

    // Duplicate
    const dup = applyBallToStream(state, makeBall(1));
    expect(dup.kind).toBe('duplicate');

    // Gap (seq 3 when expecting 2)
    const gap = applyBallToStream(state, makeBall(3));
    expect(gap).toEqual({ kind: 'gap', expectedSeq: 2, receivedSeq: 3 });

    // Catch-up balls 2 and 3 build reconnect receipt
    const r2 = applyBallToStream(state, makeBall(2), { isCatchUp: true });
    if (r2.kind === 'applied') state = r2.state;
    const r3 = applyBallToStream(state, makeBall(3), { isCatchUp: true });
    if (r3.kind === 'applied') state = r3.state;

    expect(state.lastAppliedSeq).toBe(3);
    expect(state.reconnectReceipt?.recoveredCount).toBe(2);
    expect(state.reconnectReceipt?.fromSeq).toBe(2);
    expect(state.reconnectReceipt?.toSeq).toBe(3);

    // Commentary updates ball without advancing lastAppliedSeq
    const withComm = applyCommentaryToStream(state, 2, 'Crisp single!', 'ready');
    expect(withComm.lastAppliedSeq).toBe(3);
    expect(withComm.balls.find((b) => b.seq === 2)?.commentary?.text).toBe('Crisp single!');
  });

  it('formats ball chips for boundaries, wickets, wides, and dots', () => {
    expect(formatBallChip(makeBall(1, { batterRuns: 4 }))).toEqual({ label: '4', tone: 'boundary' });
    expect(formatBallChip(makeBall(2, { dismissalType: 'bowled' }))).toEqual({ label: 'W', tone: 'wicket' });
    expect(formatBallChip(makeBall(3, { batterRuns: 0, extrasType: 'wide', extrasRuns: 1 }))).toEqual({
      label: 'WD',
      tone: 'extra'
    });
    expect(formatBallChip(makeBall(4, { batterRuns: 0 }))).toEqual({ label: '0', tone: 'dot' });
  });
});
