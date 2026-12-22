import type {
  BallEvent,
  DismissalType,
  ExtrasType,
  ScoreSnapshot,
  SimulateDeliveryRequest
} from './contracts.js';

export interface BatterInningsStats {
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  isOut: boolean;
  dismissalType: DismissalType;
}

export interface BowlerInningsStats {
  name: string;
  legalBalls: number;
  runsConceded: number;
  wickets: number;
  wides: number;
  noBalls: number;
}

export interface InningsState {
  matchId: string;
  roundId: string;
  inningsNumber: 1 | 2;
  maxOvers: number;
  battingTeam: string;
  bowlingTeam: string;
  battingOrder: string[];
  bowlingOrder: string[];
  strikerIndex: number;
  nonStrikerIndex: number;
  nextBatterIndex: number;
  bowlerIndex: number;
  runs: number;
  wickets: number;
  legalBalls: number;
  target: number | null;
  inningsComplete: boolean;
  resultText: string | null;
  batterStats: Record<string, BatterInningsStats>;
  bowlerStats: Record<string, BowlerInningsStats>;
}

export interface ReduceDeliveryOutput {
  nextState: InningsState;
  ball: BallEvent;
  overCompleted: boolean;
  completedOverNumber: number | null;
  bowlerWicketCredited: boolean;
}

export function formatOversDisplay(legalBalls: number): string {
  const completedOvers = Math.floor(legalBalls / 6);
  const ballsInOver = legalBalls % 6;
  return `${completedOvers}.${ballsInOver}`;
}

export function formatRunRate(runs: number, legalBalls: number): string {
  if (legalBalls === 0) return '0.00';
  return ((runs * 6) / legalBalls).toFixed(2);
}

export function createInitialInningsState(params: {
  matchId: string;
  roundId: string;
  inningsNumber: 1 | 2;
  maxOvers?: number;
  battingTeam: string;
  bowlingTeam: string;
  battingOrder: string[];
  bowlingOrder: string[];
  target?: number | null;
}): InningsState {
  if (params.battingOrder.length < 11) {
    throw new Error('Batting order must have at least 11 players');
  }
  if (params.bowlingOrder.length < 1) {
    throw new Error('Bowling order must have at least 1 bowler');
  }

  const batterStats: Record<string, BatterInningsStats> = {};
  for (const name of params.battingOrder) {
    batterStats[name] = {
      name,
      runs: 0,
      balls: 0,
      fours: 0,
      sixes: 0,
      isOut: false,
      dismissalType: 'none'
    };
  }

  const bowlerStats: Record<string, BowlerInningsStats> = {};
  for (const name of params.bowlingOrder) {
    bowlerStats[name] = {
      name,
      legalBalls: 0,
      runsConceded: 0,
      wickets: 0,
      wides: 0,
      noBalls: 0
    };
  }

  return {
    matchId: params.matchId,
    roundId: params.roundId,
    inningsNumber: params.inningsNumber,
    maxOvers: params.maxOvers ?? 20,
    battingTeam: params.battingTeam,
    bowlingTeam: params.bowlingTeam,
    battingOrder: [...params.battingOrder],
    bowlingOrder: [...params.bowlingOrder],
    strikerIndex: 0,
    nonStrikerIndex: 1,
    nextBatterIndex: 2,
    bowlerIndex: 0,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    target: params.target ?? null,
    inningsComplete: false,
    resultText: null,
    batterStats,
    bowlerStats
  };
}

export function validateDeliveryInput(input: SimulateDeliveryRequest): void {
  const extrasType: ExtrasType = input.extrasType ?? 'none';
  const extrasRuns = input.extrasRuns ?? 0;
  const dismissalType: DismissalType = input.dismissalType ?? 'none';

  if (extrasType === 'none' && extrasRuns !== 0) {
    throw new Error('extrasRuns must be 0 when extrasType is none');
  }
  if ((extrasType === 'wide' || extrasType === 'no_ball') && extrasRuns < 1) {
    throw new Error(`${extrasType} requires at least 1 extra run`);
  }
  if ((extrasType === 'bye' || extrasType === 'leg_bye') && extrasRuns < 1) {
    throw new Error(`${extrasType} requires at least 1 extra run`);
  }
  if (extrasType === 'wide' && input.batterRuns > 0) {
    throw new Error('batterRuns must be 0 on a wide delivery');
  }
  if ((extrasType === 'bye' || extrasType === 'leg_bye') && input.batterRuns > 0) {
    throw new Error(`batterRuns must be 0 on a ${extrasType} delivery`);
  }
  if (
    extrasType === 'wide' &&
    dismissalType !== 'none' &&
    dismissalType !== 'stumped' &&
    dismissalType !== 'run_out'
  ) {
    throw new Error(`Dismissal ${dismissalType} is not valid on a wide`);
  }
  if (
    extrasType === 'no_ball' &&
    dismissalType !== 'none' &&
    dismissalType !== 'run_out'
  ) {
    throw new Error(`Dismissal ${dismissalType} is not valid on a no-ball`);
  }
  if (input.dismissedRole === 'non_striker' && dismissalType !== 'run_out') {
    throw new Error('Only run_out can dismiss the non-striker');
  }
}

export function reduceDelivery(
  state: InningsState,
  input: SimulateDeliveryRequest,
  seq: number,
  timestampIso: string = new Date().toISOString()
): ReduceDeliveryOutput {
  if (state.inningsComplete) {
    throw new Error('Cannot apply delivery to a completed innings');
  }

  validateDeliveryInput(input);

  const extrasType: ExtrasType = input.extrasType ?? 'none';
  const extrasRuns = input.extrasRuns ?? 0;
  const dismissalType: DismissalType = input.dismissalType ?? 'none';

  const isLegal = extrasType !== 'wide' && extrasType !== 'no_ball';
  const strikerName = state.battingOrder[state.strikerIndex]!;
  const nonStrikerName = state.battingOrder[state.nonStrikerIndex]!;
  const bowlerName = state.bowlingOrder[state.bowlerIndex]!;

  const batterStats: Record<string, BatterInningsStats> = {
    ...state.batterStats,
    [strikerName]: { ...state.batterStats[strikerName]! },
    [nonStrikerName]: { ...state.batterStats[nonStrikerName]! }
  };
  const bowlerStats: Record<string, BowlerInningsStats> = {
    ...state.bowlerStats,
    [bowlerName]: { ...state.bowlerStats[bowlerName]! }
  };

  // Update runs
  const totalDeliveryRuns = input.batterRuns + extrasRuns;
  const newRuns = state.runs + totalDeliveryRuns;
  const newLegalBalls = isLegal ? state.legalBalls + 1 : state.legalBalls;

  // Batter stats (wide does not count as ball faced)
  const strikerStat = batterStats[strikerName]!;
  if (extrasType !== 'wide') {
    strikerStat.balls += 1;
  }
  strikerStat.runs += input.batterRuns;
  if (input.batterRuns === 4) strikerStat.fours += 1;
  if (input.batterRuns === 6) strikerStat.sixes += 1;

  // Bowler stats (byes & leg-byes are not conceded by bowler)
  const bowlerStat = bowlerStats[bowlerName]!;
  if (isLegal) bowlerStat.legalBalls += 1;
  if (extrasType === 'wide') bowlerStat.wides += 1;
  if (extrasType === 'no_ball') bowlerStat.noBalls += 1;
  if (extrasType === 'bye' || extrasType === 'leg_bye') {
    // team extras only; batterRuns is 0
  } else {
    bowlerStat.runsConceded += totalDeliveryRuns;
  }

  // Wicket & bowler credit
  let newWickets = state.wickets;
  let dismissedPlayer: string | null = null;
  let bowlerWicketCredited = false;
  let nextStrikerIndex = state.strikerIndex;
  let nextNonStrikerIndex = state.nonStrikerIndex;
  let nextBatterIndex = state.nextBatterIndex;

  if (dismissalType !== 'none') {
    newWickets += 1;
    const dismissNonStriker = input.dismissedRole === 'non_striker';
    dismissedPlayer = dismissNonStriker ? nonStrikerName : strikerName;

    const outStat = batterStats[dismissedPlayer]!;
    outStat.isOut = true;
    outStat.dismissalType = dismissalType;

    if (dismissalType !== 'run_out') {
      bowlerWicketCredited = true;
      bowlerStat.wickets += 1;
    }

    if (newWickets < 10 && nextBatterIndex < state.battingOrder.length) {
      if (dismissNonStriker) {
        nextNonStrikerIndex = nextBatterIndex;
      } else {
        nextStrikerIndex = nextBatterIndex;
      }
      nextBatterIndex += 1;
    }
  }

  // Strike rotation from runs run between wickets
  const runningRuns =
    extrasType === 'wide' || extrasType === 'no_ball'
      ? input.batterRuns + Math.max(0, extrasRuns - 1)
      : input.batterRuns + extrasRuns;

  if (runningRuns % 2 === 1) {
    const tmp = nextStrikerIndex;
    nextStrikerIndex = nextNonStrikerIndex;
    nextNonStrikerIndex = tmp;
  }

  // Over number & ball-in-over (1-based over; ballInOver 1..6)
  const overNumber = Math.floor(state.legalBalls / 6) + 1;
  const ballInOver = isLegal
    ? ((newLegalBalls - 1) % 6) + 1
    : (state.legalBalls % 6) + 1;

  const overCompleted = isLegal && newLegalBalls > 0 && newLegalBalls % 6 === 0;
  const completedOverNumber = overCompleted ? overNumber : null;

  // Check innings completion
  const allOut = newWickets >= 10;
  const oversExhausted = newLegalBalls >= state.maxOvers * 6;
  const chaseWon = state.inningsNumber === 2 && state.target !== null && newRuns >= state.target;
  const inningsComplete = allOut || oversExhausted || chaseWon;

  let nextBowlerIndex = state.bowlerIndex;
  if (overCompleted && !inningsComplete) {
    const tmp = nextStrikerIndex;
    nextStrikerIndex = nextNonStrikerIndex;
    nextNonStrikerIndex = tmp;
    nextBowlerIndex = (state.bowlerIndex + 1) % state.bowlingOrder.length;
  }

  let resultText: string | null = null;
  if (inningsComplete && state.inningsNumber === 2 && state.target !== null) {
    if (chaseWon) {
      const wicketsLeft = 10 - newWickets;
      resultText = `${state.battingTeam} won by ${wicketsLeft} wicket${wicketsLeft === 1 ? '' : 's'}`;
    } else if (newRuns === state.target - 1) {
      resultText = 'Match tied';
    } else {
      const margin = state.target - 1 - newRuns;
      resultText = `${state.bowlingTeam} won by ${margin} run${margin === 1 ? '' : 's'}`;
    }
  }

  const scoreAfter: ScoreSnapshot = {
    runs: newRuns,
    wickets: newWickets,
    legalBalls: newLegalBalls,
    oversDisplay: formatOversDisplay(newLegalBalls),
    runRate: formatRunRate(newRuns, newLegalBalls),
    target: state.target
  };

  const ball: BallEvent = {
    type: 'ball',
    matchId: state.matchId,
    roundId: state.roundId,
    seq,
    innings: state.inningsNumber,
    over: overNumber,
    ballInOver,
    striker: strikerName,
    nonStriker: nonStrikerName,
    bowler: bowlerName,
    batterRuns: input.batterRuns,
    extrasType,
    extrasRuns,
    isLegal,
    dismissalType,
    dismissedPlayer,
    scoreAfter,
    createdAt: timestampIso
  };

  const nextState: InningsState = {
    ...state,
    strikerIndex: nextStrikerIndex,
    nonStrikerIndex: nextNonStrikerIndex,
    nextBatterIndex,
    bowlerIndex: nextBowlerIndex,
    runs: newRuns,
    wickets: newWickets,
    legalBalls: newLegalBalls,
    inningsComplete,
    resultText,
    batterStats,
    bowlerStats
  };

  return {
    nextState,
    ball,
    overCompleted,
    completedOverNumber,
    bowlerWicketCredited
  };
}

export function replayInnings(
  initialState: InningsState,
  deliveries: Array<{ input: SimulateDeliveryRequest; seq: number; createdAt?: string }>
): InningsState {
  let current = initialState;
  for (const d of deliveries) {
    current = reduceDelivery(current, d.input, d.seq, d.createdAt).nextState;
  }
  return current;
}
