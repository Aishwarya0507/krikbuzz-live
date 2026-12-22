import { describe, expect, it } from 'vitest';
import {
  createInitialInningsState,
  formatOversDisplay,
  formatRunRate,
  reduceDelivery,
  replayInnings
} from '../cricketEngine.js';

const BATTING = Array.from({ length: 11 }, (_, i) => `Batter ${i + 1}`);
const BOWLING = ['Bowler 1', 'Bowler 2', 'Bowler 3', 'Bowler 4', 'Bowler 5'];

describe('Cricket Engine', () => {
  it('formats zero-ball run rate and legal-ball overs notation', () => {
    expect(formatRunRate(0, 0)).toBe('0.00');
    expect(formatOversDisplay(0)).toBe('0.0');
    expect(formatOversDisplay(27)).toBe('4.3');
    expect(formatRunRate(45, 27)).toBe('10.00');
  });

  it('handles runs, boundaries, wides, no-balls, byes, strike rotation, and over completion', () => {
    let state = createInitialInningsState({
      matchId: 'demo',
      roundId: 'r1',
      inningsNumber: 1,
      battingTeam: 'Team A',
      bowlingTeam: 'Team B',
      battingOrder: BATTING,
      bowlingOrder: BOWLING
    });

    // Ball 1: 1 run -> strike rotates to Batter 2
    let out = reduceDelivery(state, { batterRuns: 1, extrasType: 'none', extrasRuns: 0, dismissalType: 'none' }, 1);
    state = out.nextState;
    expect(state.battingOrder[state.strikerIndex]).toBe('Batter 2');
    expect(state.legalBalls).toBe(1);

    // Ball 2 (illegal): Wide + 1 extra -> legalBalls stays 1, Batter 2 still on strike
    out = reduceDelivery(state, { batterRuns: 0, extrasType: 'wide', extrasRuns: 1, dismissalType: 'none' }, 2);
    state = out.nextState;
    expect(out.ball.isLegal).toBe(false);
    expect(state.legalBalls).toBe(1);
    expect(state.runs).toBe(2);
    expect(state.battingOrder[state.strikerIndex]).toBe('Batter 2');

    // Ball 3 (illegal): No-ball + 4 off bat -> legalBalls stays 1, total +5
    out = reduceDelivery(state, { batterRuns: 4, extrasType: 'no_ball', extrasRuns: 1, dismissalType: 'none' }, 3);
    state = out.nextState;
    expect(out.ball.isLegal).toBe(false);
    expect(state.runs).toBe(7);
    expect(state.batterStats['Batter 2']!.fours).toBe(1);

    // Ball 4..8: 5 legal balls including 1 leg-bye (no bowler runsConceded)
    out = reduceDelivery(state, { batterRuns: 0, extrasType: 'leg_bye', extrasRuns: 1, dismissalType: 'none' }, 4);
    state = out.nextState; // legalBalls=2, odd leg_bye -> strike to Batter 1
    expect(state.battingOrder[state.strikerIndex]).toBe('Batter 1');
    expect(state.bowlerStats['Bowler 1']!.runsConceded).toBe(7); // leg-bye not added to bowler

    for (let seq = 5; seq <= 7; seq++) {
      state = reduceDelivery(state, { batterRuns: 0, extrasType: 'none', extrasRuns: 0, dismissalType: 'none' }, seq).nextState;
    }
    // 6th legal ball: 6 runs -> over completes, strike swaps (from Batter 1 to Batter 2) and bowler rotates
    out = reduceDelivery(state, { batterRuns: 6, extrasType: 'none', extrasRuns: 0, dismissalType: 'none' }, 8);
    state = out.nextState;
    expect(out.overCompleted).toBe(true);
    expect(out.completedOverNumber).toBe(1);
    expect(state.legalBalls).toBe(6);
    expect(state.runs).toBe(14);
    expect(out.ball.scoreAfter.oversDisplay).toBe('1.0');
    expect(state.battingOrder[state.strikerIndex]).toBe('Batter 2');
    expect(state.bowlingOrder[state.bowlerIndex]).toBe('Bowler 2');
  });

  it('separates bowler wicket credit from run_out and ends innings on 10 wickets', () => {
    let state = createInitialInningsState({
      matchId: 'demo',
      roundId: 'r1',
      inningsNumber: 1,
      battingTeam: 'Team A',
      bowlingTeam: 'Team B',
      battingOrder: BATTING,
      bowlingOrder: BOWLING
    });

    // Wicket 1: Bowled -> bowler credited
    let out = reduceDelivery(state, { batterRuns: 0, extrasType: 'none', extrasRuns: 0, dismissalType: 'bowled' }, 1);
    state = out.nextState;
    expect(out.bowlerWicketCredited).toBe(true);
    expect(state.bowlerStats['Bowler 1']!.wickets).toBe(1);
    expect(state.wickets).toBe(1);

    // Wicket 2: Run out non-striker -> team wicket, NO bowler credit
    out = reduceDelivery(
      state,
      { batterRuns: 0, extrasType: 'none', extrasRuns: 0, dismissalType: 'run_out', dismissedRole: 'non_striker' },
      2
    );
    state = out.nextState;
    expect(out.bowlerWicketCredited).toBe(false);
    expect(state.bowlerStats['Bowler 1']!.wickets).toBe(1);
    expect(state.wickets).toBe(2);

    // Remaining 8 wickets -> all out
    for (let seq = 3; seq <= 10; seq++) {
      out = reduceDelivery(state, { batterRuns: 0, extrasType: 'none', extrasRuns: 0, dismissalType: 'caught' }, seq);
      state = out.nextState;
    }
    expect(state.wickets).toBe(10);
    expect(state.inningsComplete).toBe(true);
  });

  it('completes chase immediately when target is reached and rejects invalid inputs', () => {
    const state = createInitialInningsState({
      matchId: 'demo',
      roundId: 'r1',
      inningsNumber: 2,
      battingTeam: 'Team B',
      bowlingTeam: 'Team A',
      battingOrder: BATTING,
      bowlingOrder: BOWLING,
      target: 5
    });

    const out = reduceDelivery(state, { batterRuns: 6, extrasType: 'none', extrasRuns: 0, dismissalType: 'none' }, 1);
    expect(out.nextState.inningsComplete).toBe(true);
    expect(out.nextState.resultText).toBe('Team B won by 10 wickets');

    expect(() =>
      reduceDelivery(state, { batterRuns: 2, extrasType: 'wide', extrasRuns: 1, dismissalType: 'none' }, 1)
    ).toThrow();
    expect(() =>
      reduceDelivery(state, { batterRuns: 0, extrasType: 'none', extrasRuns: 0, dismissalType: 'bowled', dismissedRole: 'non_striker' }, 1)
    ).toThrow();
  });

  it('replays deliveries to produce identical score state', () => {
    const initial = createInitialInningsState({
      matchId: 'demo',
      roundId: 'r1',
      inningsNumber: 1,
      battingTeam: 'Team A',
      bowlingTeam: 'Team B',
      battingOrder: BATTING,
      bowlingOrder: BOWLING
    });

    const deliveries = [
      { seq: 1, input: { batterRuns: 4, extrasType: 'none' as const, extrasRuns: 0, dismissalType: 'none' as const } },
      { seq: 2, input: { batterRuns: 0, extrasType: 'wide' as const, extrasRuns: 1, dismissalType: 'none' as const } },
      { seq: 3, input: { batterRuns: 1, extrasType: 'none' as const, extrasRuns: 0, dismissalType: 'none' as const } },
      { seq: 4, input: { batterRuns: 0, extrasType: 'none' as const, extrasRuns: 0, dismissalType: 'caught' as const } }
    ];

    const replayed = replayInnings(initial, deliveries);
    expect(replayed.runs).toBe(6);
    expect(replayed.wickets).toBe(1);
    expect(replayed.legalBalls).toBe(3);
  });
});
