import { useCallback, useEffect, useState } from 'react';
import type { LeaderboardEntry, PredictionBucket, PublicUser } from '@krikbuzz/shared';
import type { MatchViewInfo } from '../lib/streamReducer.js';

interface UserPredictionItem {
  id: string;
  innings: number;
  over: number;
  bucket: PredictionBucket;
  status: 'pending' | 'settled' | 'void';
  points: number | null;
  createdAt: string;
}

interface PredictTabProps {
  match: MatchViewInfo;
  user: PublicUser | null;
  token: string | null;
  isOffline?: boolean;
  leaderboard: LeaderboardEntry[];
  onLeaderboardLoaded: (rows: LeaderboardEntry[]) => void;
  onRequireAuth: () => void;
}

const BUCKETS: PredictionBucket[] = ['0-5', '6-10', '11+'];

export function PredictTab({
  match,
  user,
  token,
  isOffline = false,
  leaderboard,
  onLeaderboardLoaded,
  onRequireAuth
}: PredictTabProps) {
  const [myPredictions, setMyPredictions] = useState<UserPredictionItem[]>([]);
  const [openOver, setOpenOver] = useState<number | null>(
    Math.floor(match.score.legalBalls / 6) + 2
  );
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const lbRes = await fetch(`/api/matches/${encodeURIComponent(match.id)}/leaderboard`);
      if (lbRes.ok) {
        const lbData = (await lbRes.json()) as { leaderboard: LeaderboardEntry[] };
        onLeaderboardLoaded(lbData.leaderboard);
      }

      if (token) {
        const meRes = await fetch(`/api/matches/${encodeURIComponent(match.id)}/predictions/me`, {
          headers: { Authorization: `Bearer ${token}` }
        });
        if (meRes.ok) {
          const meData = (await meRes.json()) as {
            currentOpenOver: number | null;
            predictions: UserPredictionItem[];
          };
          setOpenOver(meData.currentOpenOver);
          setMyPredictions(meData.predictions);
        }
      }
    } catch {
      // handled cleanly by existing UI state
    }
  }, [match.id, onLeaderboardLoaded, token]);

  useEffect(() => {
    void loadData();
  }, [loadData, match.lastSeq]);

  const existingForOpenOver = openOver
    ? myPredictions.find(
        (p) => p.innings === match.currentInnings && p.over === openOver
      )
    : undefined;

  const handlePredict = async (bucket: PredictionBucket) => {
    if (!token || !openOver || isOffline) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/matches/${encodeURIComponent(match.id)}/predictions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          innings: match.currentInnings,
          over: openOver,
          bucket,
          roundId: match.roundId
        })
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({
          kind: 'error',
          text: data?.error?.message ?? 'Unable to submit prediction'
        });
      } else {
        setFeedback({
          kind: 'ok',
          text: `Locked in "${bucket}" for Innings ${match.currentInnings}, Over ${openOver}!`
        });
        await loadData();
      }
    } catch {
      setFeedback({ kind: 'error', text: 'Network error submitting prediction' });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="tab-panel predict-grid">
      <section className="panel-card">
        <h3>Predict Upcoming Over</h3>
        <p className="muted-inline" style={{ fontSize: '0.85rem' }}>
          Exact bucket = <strong>10 pts</strong> · Adjacent = <strong>3 pts</strong> · Locks on the over&apos;s first ball.
        </p>

        {!user ? (
          <div className="auth-prompt">
            <p>Sign in with a fan account to submit over predictions and earn points.</p>
            <button type="button" className="btn-primary" onClick={onRequireAuth}>
              Sign In to Predict
            </button>
          </div>
        ) : openOver === null ? (
          <div className="empty-card">Final over is underway; next round opens shortly.</div>
        ) : (
          <div className="predict-box">
            <div className="over-banner">
              Innings {match.currentInnings} · <strong>Over {openOver}</strong>
              {existingForOpenOver && (
                <span className="picked-pill">Picked: {existingForOpenOver.bucket}</span>
              )}
            </div>

            <div className="bucket-row">
              {BUCKETS.map((bucket) => (
                <button
                  key={bucket}
                  type="button"
                  className={`bucket-btn ${existingForOpenOver?.bucket === bucket ? 'selected' : ''}`}
                  disabled={isOffline || submitting || Boolean(existingForOpenOver)}
                  onClick={() => void handlePredict(bucket)}
                >
                  {bucket} runs
                </button>
              ))}
            </div>

            {feedback && (
              <div
                className={feedback.kind === 'ok' ? 'alert-ok' : 'alert-error'}
                role="status"
                style={{ marginTop: '0.75rem' }}
              >
                {feedback.text}
              </div>
            )}
          </div>
        )}

        {user && myPredictions.length > 0 && (
          <div className="my-preds">
            <h4>Your Predictions (Current Round)</h4>
            <ul className="mini-list">
              {myPredictions.slice(0, 6).map((p) => (
                <li key={p.id} className="mini-item">
                  <span>
                    Inn {p.innings} · Ov {p.over} · <strong>{p.bucket}</strong>
                  </span>
                  <span className={`pred-status pred-${p.status}`}>
                    {p.status === 'settled'
                      ? `+${p.points ?? 0} pts`
                      : p.status === 'void'
                        ? 'Void (incomplete)'
                        : 'Pending'}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      <section className="panel-card">
        <h3>Round Leaderboard</h3>
        {leaderboard.length === 0 ? (
          <div className="empty-card">No points awarded in this round yet.</div>
        ) : (
          <div className="table-wrap">
            <table className="sc-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Fan</th>
                  <th>Pts</th>
                  <th>Exact</th>
                </tr>
              </thead>
              <tbody>
                {leaderboard.map((row) => (
                  <tr key={row.userId}>
                    <td>{row.rank}</td>
                    <td>{row.name}</td>
                    <td>
                      <strong>{row.points}</strong>
                    </td>
                    <td>{row.exactPredictions}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
