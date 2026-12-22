import { formatBallChip, type FeedBall, type ReconnectReceipt } from '../lib/streamReducer.js';

interface LiveFeedTabProps {
  balls: FeedBall[];
  receipt: ReconnectReceipt | null;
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

export function LiveFeedTab({ balls, receipt, onDismissReceipt }: LiveFeedTabProps) {
  const ordered = [...balls].reverse();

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

      {ordered.length === 0 ? (
        <div className="empty-card">Waiting for the first simulated delivery...</div>
      ) : (
        <ul className="feed-list">
          {ordered.map((ball) => {
            const chip = formatBallChip(ball);
            return (
              <li key={ball.seq} className="feed-item">
                <div className="feed-item-top">
                  <span className="over-tag">
                    Ov {ball.over - 1}.{ball.ballInOver} · #{ball.seq}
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
      )}
    </div>
  );
}
