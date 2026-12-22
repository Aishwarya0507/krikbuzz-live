import type { BallEvent, ScoreSnapshot } from '@krikbuzz/shared';

export interface FeedBall extends BallEvent {
  commentary?: {
    text: string;
    status: 'pending' | 'ready' | 'fallback';
  } | null;
}

export interface MatchConditions {
  venue: string;
  pitch: string;
  weather: string;
  timeContext: string;
}

export interface MatchViewInfo {
  id: string;
  roundId: string;
  title: string;
  isSimulated: true;
  teamA: string;
  teamB: string;
  battingTeam: string;
  bowlingTeam: string;
  status: 'live' | 'innings_break' | 'completed';
  lastSeq: number;
  currentInnings: number;
  conditions: MatchConditions;
  score: ScoreSnapshot;
}

export interface ReconnectReceipt {
  recoveredCount: number;
  fromSeq: number;
  toSeq: number;
  recoveredAt: string;
}

export interface StreamState {
  match: MatchViewInfo | null;
  balls: FeedBall[];
  lastAppliedSeq: number;
  reconnectReceipt: ReconnectReceipt | null;
}

export type ApplyBallResult =
  | { kind: 'applied'; state: StreamState }
  | { kind: 'duplicate'; state: StreamState }
  | { kind: 'gap'; expectedSeq: number; receivedSeq: number };

export function applyBallToStream(
  state: StreamState,
  ball: FeedBall,
  options?: { isCatchUp?: boolean }
): ApplyBallResult {
  if (ball.seq <= state.lastAppliedSeq) {
    return { kind: 'duplicate', state };
  }

  if (state.lastAppliedSeq > 0 && ball.seq > state.lastAppliedSeq + 1) {
    return {
      kind: 'gap',
      expectedSeq: state.lastAppliedSeq + 1,
      receivedSeq: ball.seq
    };
  }

  const nextBalls = [...state.balls, ball].slice(-120);
  const nextMatch = state.match
    ? {
        ...state.match,
        roundId: ball.roundId,
        lastSeq: ball.seq,
        currentInnings: ball.innings,
        score: ball.scoreAfter
      }
    : null;

  let nextReceipt = state.reconnectReceipt;
  if (options?.isCatchUp) {
    const prev = state.reconnectReceipt;
    if (prev && prev.toSeq + 1 === ball.seq) {
      nextReceipt = {
        ...prev,
        recoveredCount: prev.recoveredCount + 1,
        toSeq: ball.seq,
        recoveredAt: new Date().toISOString()
      };
    } else {
      nextReceipt = {
        recoveredCount: 1,
        fromSeq: ball.seq,
        toSeq: ball.seq,
        recoveredAt: new Date().toISOString()
      };
    }
  }

  return {
    kind: 'applied',
    state: {
      match: nextMatch,
      balls: nextBalls,
      lastAppliedSeq: ball.seq,
      reconnectReceipt: nextReceipt
    }
  };
}

export function applyCommentaryToStream(
  state: StreamState,
  ballSeq: number,
  text: string,
  status: 'ready' | 'fallback'
): StreamState {
  let changed = false;
  const balls = state.balls.map((b) => {
    if (b.seq !== ballSeq) return b;
    changed = true;
    return { ...b, commentary: { text, status } };
  });
  return changed ? { ...state, balls } : state;
}

export function formatBallChip(ball: BallEvent): { label: string; tone: 'dot' | 'run' | 'boundary' | 'wicket' | 'extra' } {
  if (ball.dismissalType !== 'none') {
    return { label: 'W', tone: 'wicket' };
  }
  if (ball.extrasType === 'wide') {
    return { label: ball.extrasRuns > 1 ? `WD+${ball.extrasRuns - 1}` : 'WD', tone: 'extra' };
  }
  if (ball.extrasType === 'no_ball') {
    return { label: ball.batterRuns > 0 ? `NB+${ball.batterRuns}` : 'NB', tone: 'extra' };
  }
  if (ball.extrasType === 'bye') {
    return { label: `B${ball.extrasRuns}`, tone: 'extra' };
  }
  if (ball.extrasType === 'leg_bye') {
    return { label: `LB${ball.extrasRuns}`, tone: 'extra' };
  }
  if (ball.batterRuns === 4 || ball.batterRuns === 6) {
    return { label: String(ball.batterRuns), tone: 'boundary' };
  }
  if (ball.batterRuns === 0) {
    return { label: '0', tone: 'dot' };
  }
  return { label: String(ball.batterRuns), tone: 'run' };
}
