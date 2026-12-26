import { useMemo, useState } from 'react';
import { formatBallChip, type FeedBall, type ReconnectReceipt } from '../lib/streamReducer.js';
import type { InningsSummaryItem } from './AskTab.js';

interface LiveFeedTabProps {
  balls: FeedBall[];
  currentInnings: number;
  receipt: ReconnectReceipt | null;
  latestSummary?: InningsSummaryItem | null;
  onDismissReceipt: () => void;
}

function describeBallEvent(ball: FeedBall): string {
  if (ball.dismissalType !== 'none') {
    return `WICKET! ${ball.dismissedPlayer ?? ball.striker} (${ball.dismissalType.replace('_', ' ')}) off ${ball.bowler}`;
  }
  if (ball.extrasType === 'wide') {
    return `Wide ball by ${ball.bowler} (+${ball.extrasRuns})`;
  }
  if (ball.extrasType === 'no_ball') {
    return `No-ball by ${ball.bowler} (+${ball.batterRuns + ball.extrasRuns})`;
  }
  if (ball.extrasType === 'bye' || ball.extrasType === 'leg_bye') {
    return `${ball.extrasType.replace('_', ' ')} (${ball.extrasRuns} run${ball.extrasRuns > 1 ? 's' : ''})`;
  }
  if (ball.batterRuns === 4) return `FOUR! ${ball.striker} off ${ball.bowler}`;
  if (ball.batterRuns === 6) return `SIX! ${ball.striker} off ${ball.bowler}`;
  if (ball.batterRuns === 0) return `Dot ball — ${ball.bowler} to ${ball.striker}`;
  return `${ball.batterRuns} run${ball.batterRuns > 1 ? 's' : ''} — ${ball.striker} off ${ball.bowler}`;
}

export function LiveFeedTab({
  balls,
  currentInnings,
  receipt,
  latestSummary,
  onDismissReceipt
}: LiveFeedTabProps) {
  const [dismissedSummaryKey, setDismissedSummaryKey] = useState<string | null>(null);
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

  // Follow live over automatically unless user explicitly selects a past over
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
          <button type="button" className="btn-ghost" onClick={onDismissReceipt}>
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
          {/* Over Selector Navigation */}
          <div className="over-nav-card">
            <div className="over-nav-header">
              <span className="over-nav-title">
                Innings {currentInnings} · Select Over
              </span>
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
                    Ov {g.overNumber}
                    {isLive && <span className="over-live-dot" aria-label="Current over" />}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Selected Over Summary + Balls */}
          {selectedGroup && (
            <div className="selected-over-card">
              <div className="selected-over-head">
                <div>
                  <strong>
                    Over {selectedGroup.overNumber}{' '}
                    {selectedGroup.overNumber === liveOverNumber && (
                      <span className="tag-live-inline">LIVE</span>
                    )}
                  </strong>
                  <span className="muted-inline" style={{ marginLeft: '0.5rem', fontSize: '0.82rem' }}>
                    Bowler: {selectedGroup.bowler}
                  </span>
                </div>
                <div className="selected-over-totals">
                  <span>{selectedGroup.totalRuns} runs</span>
                  {selectedGroup.wickets > 0 && (
                    <span className="wicket-pill">{selectedGroup.wickets} W</span>
                  )}
                </div>
              </div>

              <ul className="feed-list">
                {[...selectedGroup.balls].reverse().map((ball) => {
                  const chip = formatBallChip(ball);
                  return (
                    <li key={ball.seq} className="feed-item">
                      <div className="feed-item-top">
                        <span className="over-tag">
                          {ball.over - 1}.{ball.ballInOver} · seq #{ball.seq}
                        </span>
                        <span className={`ball-chip chip-${chip.tone}`}>{chip.label}</span>
                      </div>
                      <div className="feed-event">{describeBallEvent(ball)}</div>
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
