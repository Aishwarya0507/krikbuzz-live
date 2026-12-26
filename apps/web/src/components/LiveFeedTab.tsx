import { useMemo, useState } from 'react';
import { useAutoAnimate } from '@formkit/auto-animate/react';
import { formatBallChip, type FeedBall, type ReconnectReceipt } from '../lib/streamReducer.js';
import type { InningsSummaryItem } from './AskTab.js';

interface LiveFeedTabProps {
  balls: FeedBall[];
  currentInnings: number;
  receipt: ReconnectReceipt | null;
  latestSummary?: InningsSummaryItem | null;
  onDismissReceipt: () => void;
}

interface BallOutcomeMeta {
  tag: string;
  tone: 'wicket' | 'boundary' | 'extra' | 'dot' | 'run';
  headline: string;
}

function getBallOutcomeMeta(ball: FeedBall): BallOutcomeMeta {
  if (ball.dismissalType !== 'none') {
    return {
      tag: 'WICKET',
      tone: 'wicket',
      headline: `${ball.dismissedPlayer ?? ball.striker} (${ball.dismissalType.replace('_', ' ')}) off ${ball.bowler}`
    };
  }
  if (ball.extrasType === 'wide') {
    return {
      tag: 'WIDE',
      tone: 'extra',
      headline: `${ball.bowler} to ${ball.striker} (+${ball.extrasRuns})`
    };
  }
  if (ball.extrasType === 'no_ball') {
    return {
      tag: 'NO BALL',
      tone: 'extra',
      headline: `${ball.bowler} to ${ball.striker} (+${ball.batterRuns + ball.extrasRuns})`
    };
  }
  if (ball.extrasType === 'bye' || ball.extrasType === 'leg_bye') {
    return {
      tag: ball.extrasType === 'leg_bye' ? 'LEG BYE' : 'BYE',
      tone: 'extra',
      headline: `${ball.extrasRuns} extra run${ball.extrasRuns > 1 ? 's' : ''} (${ball.bowler} to ${ball.striker})`
    };
  }
  if (ball.batterRuns === 6) {
    return {
      tag: 'SIX',
      tone: 'boundary',
      headline: `${ball.striker} off ${ball.bowler}`
    };
  }
  if (ball.batterRuns === 4) {
    return {
      tag: 'FOUR',
      tone: 'boundary',
      headline: `${ball.striker} off ${ball.bowler}`
    };
  }
  if (ball.batterRuns === 0) {
    return {
      tag: 'DOT',
      tone: 'dot',
      headline: `${ball.bowler} to ${ball.striker}`
    };
  }
  return {
    tag: `${ball.batterRuns} RUN${ball.batterRuns > 1 ? 'S' : ''}`,
    tone: 'run',
    headline: `${ball.striker} off ${ball.bowler}`
  };
}

export function LiveFeedTab({
  balls,
  currentInnings,
  receipt,
  latestSummary,
  onDismissReceipt
}: LiveFeedTabProps) {
  const [dismissedSummaryKey, setDismissedSummaryKey] = useState<string | null>(null);
  const [showSeqDetails, setShowSeqDetails] = useState(false);
  const [feedListRef] = useAutoAnimate<HTMLUListElement>({ duration: 220 });

  const inningsBalls = useMemo(
    () => balls.filter((b) => b.innings === currentInnings),
    [balls, currentInnings]
  );

  const overGroups = useMemo(() => {
    const map = new Map<number, FeedBall[]>();
    for (const b of inningsBalls) {
      const list = map.get(b.over) ?? [];
      list.push(b);
      map.set(b.over, list);
    }
    return [...map.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([overNumber, list]) => {
        const totalRuns = list.reduce((s, b) => s + b.batterRuns + b.extrasRuns, 0);
        const wickets = list.filter((b) => b.dismissalType !== 'none').length;
        const bowler = list[list.length - 1]?.bowler ?? '';
        return { overNumber, balls: list, totalRuns, wickets, bowler };
      });
  }, [inningsBalls]);

  const liveOverNumber = overGroups[overGroups.length - 1]?.overNumber ?? null;
  const [pinnedOver, setPinnedOver] = useState<number | null>(null);

  // Keep user on their chosen past over even as live deliveries arrive
  const activeOverNumber =
    pinnedOver !== null && overGroups.some((g) => g.overNumber === pinnedOver)
      ? pinnedOver
      : liveOverNumber;

  const isViewingLiveOver = activeOverNumber === liveOverNumber;
  const selectedGroup =
    overGroups.find((g) => g.overNumber === activeOverNumber) ??
    overGroups[overGroups.length - 1] ??
    null;

  const selectedIndex = selectedGroup
    ? overGroups.findIndex((g) => g.overNumber === selectedGroup.overNumber)
    : -1;

  return (
    <div className="tab-panel">
      {receipt && (
        <div className="receipt-banner" role="status" aria-live="polite">
          <div>
            <strong>Reconnect receipt:</strong> Recovered {receipt.recoveredCount} missed delivery
            {receipt.recoveredCount === 1 ? '' : 's'} (seq #{receipt.fromSeq}
            {receipt.toSeq > receipt.fromSeq ? `–#${receipt.toSeq}` : ''}).
          </div>
          <button type="button" className="btn-ghost-sm" onClick={onDismissReceipt}>
            Dismiss
          </button>
        </div>
      )}

      {latestSummary &&
        dismissedSummaryKey !== `${latestSummary.roundId}_${latestSummary.innings}` && (
          <div className="summary-banner" role="region" aria-label="Latest Innings Highlights">
            <div className="panel-head" style={{ marginBottom: '0.4rem' }}>
              <strong>Innings {latestSummary.innings} AI Highlights</strong>
              <button
                type="button"
                className="btn-ghost-xs"
                onClick={() =>
                  setDismissedSummaryKey(`${latestSummary.roundId}_${latestSummary.innings}`)
                }
              >
                Hide
              </button>
            </div>
            <ul className="highlight-list" style={{ marginTop: 0 }}>
              {latestSummary.highlights.map((h, i) => (
                <li key={i}>{h}</li>
              ))}
            </ul>
          </div>
        )}

      {overGroups.length === 0 ? (
        <div className="empty-card">Waiting for the first simulated delivery...</div>
      ) : (
        <>
          <div className="over-nav-card">
            <div className="over-nav-header">
              <div className="over-nav-title-group">
                <span className="over-nav-title">Innings {currentInnings} Commentary</span>
                <span className="over-nav-sub">{overGroups.length} over(s) recorded</span>
              </div>
              <div className="over-nav-controls">
                <button
                  type="button"
                  className="btn-ghost-sm"
                  disabled={selectedIndex <= 0}
                  onClick={() => {
                    const prev = overGroups[selectedIndex - 1];
                    if (prev) setPinnedOver(prev.overNumber);
                  }}
                >
                  ‹ Prev
                </button>
                <button
                  type="button"
                  className="btn-ghost-sm"
                  disabled={selectedIndex >= overGroups.length - 1}
                  onClick={() => {
                    const next = overGroups[selectedIndex + 1];
                    if (next) {
                      setPinnedOver(
                        next.overNumber === liveOverNumber ? null : next.overNumber
                      );
                    }
                  }}
                >
                  Next ›
                </button>
                {!isViewingLiveOver && liveOverNumber !== null && (
                  <button
                    type="button"
                    className="btn-live-jump"
                    onClick={() => setPinnedOver(null)}
                  >
                    Live: Ov {liveOverNumber}
                  </button>
                )}
              </div>
            </div>

            <div className="over-pills-row" role="tablist" aria-label="Overs">
              {overGroups.map((g) => {
                const isSelected = g.overNumber === activeOverNumber;
                const isLive = g.overNumber === liveOverNumber;
                return (
                  <button
                    key={g.overNumber}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    className={`over-pill ${isSelected ? 'selected' : ''} ${isLive ? 'is-live' : ''}`}
                    onClick={() => setPinnedOver(isLive ? null : g.overNumber)}
                  >
                    <span>Ov {g.overNumber}</span>
                    {isLive && <span className="over-live-dot" aria-label="Current over" />}
                  </button>
                );
              })}
            </div>
          </div>

          {selectedGroup && (
            <div className="selected-over-card">
              <div className="selected-over-head">
                <div className="selected-over-title">
                  <strong>
                    Over {selectedGroup.overNumber}
                  </strong>
                  {selectedGroup.overNumber === liveOverNumber && (
                    <span className="tag-live-inline">LIVE</span>
                  )}
                  <span className="muted-inline" style={{ fontSize: '0.82rem' }}>
                    Bowler: {selectedGroup.bowler}
                  </span>
                </div>
                <div className="selected-over-totals">
                  <span className="over-runs-badge">{selectedGroup.totalRuns} runs</span>
                  {selectedGroup.wickets > 0 && (
                    <span className="wicket-pill">{selectedGroup.wickets} W</span>
                  )}
                  <button
                    type="button"
                    className="btn-ghost-xs"
                    aria-expanded={showSeqDetails}
                    onClick={() => setShowSeqDetails((v) => !v)}
                  >
                    {showSeqDetails ? 'Hide details' : 'Details'}
                  </button>
                </div>
              </div>

              <ul className="feed-list" ref={feedListRef}>
                {[...selectedGroup.balls].reverse().map((ball) => {
                  const chip = formatBallChip(ball);
                  const outcome = getBallOutcomeMeta(ball);
                  return (
                    <li key={ball.seq} className={`feed-item feed-item-${outcome.tone}`}>
                      <div className="feed-ball-col">
                        <span className="over-tag">
                          {ball.over - 1}.{ball.ballInOver}
                        </span>
                        <span className={`ball-chip chip-${chip.tone}`}>{chip.label}</span>
                      </div>
                      <div className="feed-body-col">
                        <div className="feed-event-row">
                          <span className={`outcome-tag outcome-${outcome.tone}`}>
                            {outcome.tag}
                          </span>
                          <span className="feed-event">{outcome.headline}</span>
                          {showSeqDetails && (
                            <span className="seq-detail-badge">seq #{ball.seq}</span>
                          )}
                        </div>
                        <div className="feed-commentary">
                          {ball.commentary ? (
                            <>
                              <span>{ball.commentary.text}</span>
                              {ball.commentary.status === 'fallback' && (
                                <span className="tag-fallback">Basic fallback</span>
                              )}
                            </>
                          ) : (
                            <span className="muted-inline">AI commentary pending...</span>
                          )}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </>
      )}
    </div>
  );
}
