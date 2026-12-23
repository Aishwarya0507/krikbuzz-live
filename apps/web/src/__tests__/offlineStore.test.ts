import { describe, expect, it } from 'vitest';
import { loadOfflineSnapshot, saveOfflineSnapshot } from '../lib/offlineStore.js';
import { applyBallToStream, type StreamState } from '../lib/streamReducer.js';

describe('Module 12 — Offline PWA Store & Cursor Continuity', () => {
  it('handles missing IndexedDB gracefully without throwing', async () => {
    await expect(loadOfflineSnapshot('demo')).resolves.toBeNull();
    await expect(
      saveOfflineSnapshot({
        matchId: 'demo',
        match: {
          id: 'demo',
          roundId: 'round_demo_1',
          title: 'Demo',
          isSimulated: true,
          teamA: 'A',
          teamB: 'B',
          battingTeam: 'A',
          bowlingTeam: 'B',
          status: 'live',
          lastSeq: 5,
          currentInnings: 1,
          conditions: { venue: 'V', pitch: 'P', weather: 'W', timeContext: 'T' },
          score: { runs: 10, wickets: 0, legalBalls: 5, oversDisplay: '0.5', runRate: '12.00', target: null }
        },
        balls: [],
        lastAppliedSeq: 5,
        savedAt: '2026-12-23T12:00:00.000Z'
      })
    ).resolves.toBeUndefined();
  });

  it('resumes stream cleanly from a cached offline lastAppliedSeq', () => {
    const cachedState: StreamState = {
      match: null,
      balls: [],
      lastAppliedSeq: 10,
      reconnectReceipt: null
    };

    const res = applyBallToStream(
      cachedState,
      {
        type: 'ball',
        matchId: 'demo',
        roundId: 'round_demo_1',
        seq: 11,
        innings: 1,
        over: 2,
        ballInOver: 5,
        striker: 'Aarav Rao',
        nonStriker: 'Vikram Sen',
        bowler: 'Kabir Das',
        batterRuns: 4,
        extrasType: 'none',
        extrasRuns: 0,
        isLegal: true,
        dismissalType: 'none',
        dismissedPlayer: null,
        scoreAfter: { runs: 22, wickets: 0, legalBalls: 11, oversDisplay: '1.5', runRate: '12.00', target: null },
        createdAt: '2026-12-23T12:00:02.000Z'
      },
      { isCatchUp: true }
    );

    expect(res.kind).toBe('applied');
    if (res.kind === 'applied') {
      expect(res.state.lastAppliedSeq).toBe(11);
      expect(res.state.reconnectReceipt?.recoveredCount).toBe(1);
    }
  });
});
