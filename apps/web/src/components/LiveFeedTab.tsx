import { useMemo, useState } from 'react';
import { formatBallChip, type FeedBall, type ReconnectReceipt } from '../lib/streamReducer.js';

interface LiveFeedTabProps {
  balls: FeedBall[];
  receipt: ReconnectReceipt | null;
  onDismissReceipt: () => void;
}

function describeBallEvent(ball: FeedBall): string {
  if (ball.dismissalType !== 'none') {
    return `WICKET! ${ball.dismissedPlayer ?? ball.striker} (${ball.dismissalType.replace('_', ' ')}) b ${ball.bowler}`;
  }
  if (ball.extrasType === 'wide') {
    return `Wide ball by ${ball.bowler} (+${ball.extrasRuns})`;
  }
  if (ball.extrasType === 'no_ball') {
    return `No-ball by ${ball.bowler} (+${ball.batterRuns + ball.extrasRuns})`;
  }
  if (ball.extrasType === 'bye' || ball.extrasType === 'leg_bye') {
    return `${ball.extrasType.replace('_', ' ')} (+${ball.extrasRuns})`;
  }
  if (ball.batterRuns === 4) return `FOUR! ${ball.striker} off ${ball.bowler}`;
  if (ball.batterRuns === 6) return `SIX! ${ball.striker} off ${ball.bowler}`;
  if (ball.batterRuns === 0) return `Dot ball — ${ball.bowler} to ${ball.striker}`;
  return `${ball.batterRuns} run${ball.batterRuns > 1 ? 's' : ''} — ${ball.striker} off ${ball.bowler}`;
}

interface OverGroup {
  key: string;
  innings: number;
  over: number;
  totalRuns: number;
  wickets: number;
  balls: FeedBall[];
}

export function LiveFeedTab({ balls, receipt, onDismissReceipt }: LiveFeedTabProps) {
  const [selectedOverKey, setSelectedOverKey] = useState<string | null>(null);

  const overGroups = useMemo<OverGroup[]>(() => {
    const map = new Map<string, OverGroup>();
    for (const ball of balls) {
      const key = `${ball.innings}-${ball.over}`;
      let grp = map.get(key);
      if (!grp) {
        grp = {
          key,
          innings: ball.innings,
          over: ball.over,
          totalRuns: 0,
          wickets: 0,
          balls: []
        };
        map.set(key, grp);
      }
      grp.balls.push(ball);
      grp.totalRuns += ball.batterRuns + ball.extrasRuns;
      if (ball.dismissalType !== 'none') grp.wickets += 1;
    }
    return [...map.values()].reverse();
  }, [balls]);

  const latestGroup = overGroups[0] ?? null;
  const activeGroup =
    (selectedOverKey ? overGroups.find((g) => g.key === selectedOverKey) : null) ??
    latestGroup;
  const isViewingPrevious =
    Boolean(selectedOverKey) && Boolean(latestGroup) && activeGroup?.key !== latestGroup?.key;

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

      {overGroups.length === 0 ? (
        <div className="empty-card">Waiting for the first simulated delivery...</div>
      ) : (
        <>
          <div className="over-selector-bar">
            <div className="over-selector-header">
              <span className="section-label">Overs</span>
              {isViewingPrevious && latestGroup && (
                <button
                  type="button"
                  className="jump-live-btn"
                  onClick={() => setSelectedOverKey(null)}
                >
                  Jump to Live Over (Ov {latestGroup.over})
                </button>
              )}
            </div>

            <div className="over-pills" role="tablist" aria-label="Select over">
              {overGroups.map((grp, idx) => {
                const isLive = idx === 0;
                const isSelected = activeGroup?.key === grp.key;
                return (
                  <button
                    key={grp.key}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    className={`over-pill ${isSelected ? 'selected' : ''} ${isLive ? 'is-live' : ''}`}
                    onClick={() => setSelectedOverKey(isLive ? null : grp.key)}
                  >
                    <span className="over-pill-title">
                      {isLive && <span className="over-live-dot" aria-hidden="true" />}
                      Inn {grp.innings} · Ov {grp.over}
                    </span>
                    <span className="over-pill-runs">
                      {grp.totalRuns}r{grp.wickets > 0 ? ` · ${grp.wickets}w` : ''}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {activeGroup && (
            <section className="over-detail-card" aria-label={`Over ${activeGroup.over} deliveries`}>
              <div className="over-detail-header">
                <div>
                  <h3 className="over-detail-title">
                    Innings {activeGroup.innings} · Over {activeGroup.over}
                    {activeGroup.key === latestGroup?.key && (
                      <span className="live-tag">LIVE</span>
                    )}
                  </h3>
                  <span className="muted-inline" style={{ fontSize: '0.8rem' }}>
                    {activeGroup.balls.length} deliveries · {activeGroup.totalRuns} runs
                    {activeGroup.wickets > 0 ? ` · ${activeGroup.wickets} wicket(s)` : ''}
                  </span>
                </div>
                <div className="over-mini-chips">
                  {activeGroup.balls.map((b) => {
                    const chip = formatBallChip(b);
                    return (
                      <span key={b.seq} className={`ball-chip sm chip-${chip.tone}`}>
                        {chip.label}
                      </span>
                    );
                  })}
                </div>
              </div>

              <ul className="feed-list">
                {[...activeGroup.balls].reverse().map((ball) => {
                  const chip = formatBallChip(ball);
                  return (
                    <li key={ball.seq} className="feed-item">
                      <div className="feed-item-top">
                        <span className="over-tag">
                          Ball {ball.over - 1}.{ball.ballInOver} · #{ball.seq}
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
            </section>
          )}
        </>
      )}
    </div>
  );
}
