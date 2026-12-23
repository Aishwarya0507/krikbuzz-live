import type { AskResponse } from '@krikbuzz/shared';
import type { FeedBall, MatchViewInfo } from './streamReducer.js';

export function answerOfflineFromSnapshot(
  question: string,
  match: MatchViewInfo,
  balls: FeedBall[],
  asOfSeq: number
): AskResponse {
  const q = question.toLowerCase();

  if (/\b(career|odi|test\s+match|ipl|world\s+cup|history)\b/i.test(q)) {
    return {
      answer:
        'Career records and external tournament history are unavailable. (Offline cached snapshot)',
      asOfSeq,
      grounded: true,
      evidence: [{ factId: 'offline_scope', label: 'Mode', value: 'Offline cached snapshot' }]
    };
  }

  if (/\b(who\s+will\s+win|definitely\s+win|guarantee|win\s+probability|odds)\b/i.test(q)) {
    return {
      answer:
        'I cannot predict or guarantee a match winner or invent win-probability percentages. (Offline cached snapshot)',
      asOfSeq,
      grounded: true,
      evidence: [
        {
          factId: 'score',
          label: 'Cached Score',
          value: `${match.battingTeam} ${match.score.runs}/${match.score.wickets} (${match.score.oversDisplay} ov)`
        }
      ]
    };
  }

  if (/\b(venue|pitch|weather|stadium|where|conditions|floodlights)\b/i.test(q)) {
    return {
      answer: `Cached conditions at ${match.conditions.venue}: ${match.conditions.pitch}. Weather: ${match.conditions.weather}.`,
      asOfSeq,
      grounded: true,
      evidence: [
        { factId: 'venue', label: 'Venue', value: match.conditions.venue },
        { factId: 'pitch', label: 'Pitch', value: match.conditions.pitch }
      ]
    };
  }

  if (/\b(top\s+scorer|most\s+runs|highest\s+runs|best\s+batter)\b/i.test(q)) {
    const innBalls = balls.filter((b) => b.innings === match.currentInnings);
    const totals = new Map<string, number>();
    for (const b of innBalls) {
      totals.set(b.striker, (totals.get(b.striker) ?? 0) + b.batterRuns);
    }
    const sorted = [...totals.entries()].sort((a, b) => b[1] - a[1]);
    const top = sorted[0];
    return {
      answer: top
        ? `From cached deliveries, ${top[0]} leads recent scoring with ${top[1]} runs.`
        : 'No cached deliveries available for top scorer yet.',
      asOfSeq,
      grounded: true,
      evidence: top
        ? [{ factId: 'top_cached', label: 'Top in Cached Window', value: `${top[0]} (${top[1]})` }]
        : []
    };
  }

  if (/\b(wicket\s+taker|most\s+wickets|leading\s+bowler|best\s+bowler)\b/i.test(q)) {
    const innBalls = balls.filter((b) => b.innings === match.currentInnings);
    const wkts = new Map<string, number>();
    for (const b of innBalls) {
      if (b.dismissalType !== 'none' && b.dismissalType !== 'run_out') {
        wkts.set(b.bowler, (wkts.get(b.bowler) ?? 0) + 1);
      }
    }
    const sorted = [...wkts.entries()].sort((a, b) => b[1] - a[1]);
    const top = sorted[0];
    return {
      answer: top
        ? `From cached deliveries, ${top[0]} has ${top[1]} wicket(s).`
        : 'No bowler wickets in the cached delivery window.',
      asOfSeq,
      grounded: true,
      evidence: top
        ? [{ factId: 'wkts_cached', label: 'Bowler in Cached Window', value: `${top[0]} (${top[1]}w)` }]
        : []
    };
  }

  return {
    answer: `Cached score (offline): ${match.battingTeam} ${match.score.runs}/${match.score.wickets} in ${match.score.oversDisplay} overs (CRR ${match.score.runRate}).`,
    asOfSeq,
    grounded: true,
    evidence: [
      {
        factId: 'cached_score',
        label: 'Cached Score',
        value: `${match.score.runs}/${match.score.wickets} (${match.score.oversDisplay} ov)`
      },
      { factId: 'cached_crr', label: 'CRR', value: match.score.runRate }
    ]
  };
}
