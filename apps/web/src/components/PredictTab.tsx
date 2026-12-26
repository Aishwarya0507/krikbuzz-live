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

const BUCKET_META: Array<{ bucket: PredictionBucket; title: string; subtitle: string }> = [
  { bucket: '0-5', title: '0–5 Runs', subtitle: 'Tight over' },
  { bucket: '6-10', title: '6–10 Runs', subtitle: 'Balanced' },
  { bucket: '11+', title: '11+ Runs', subtitle: 'Big over' }
];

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
    if (!token || !openOver || isOffline || submitting || existingForOpenOver) return;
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
          text: `Confirmed "${bucket} runs" for Innings ${match.currentInnings}, Over ${openOver}.`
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
    <div className="tab-panel predict-stack">
      <section className="panel-card">
        <div className="panel-head">
          <div>
            <h3>Over Prediction</h3>
            <span className="panel-sub">Exact 10 pts · Adjacent 3 pts</span>
          </div>
          {existingForOpenOver ? (
            <span className="picked-pill">Confirmed</span>
          ) : openOver !== null && user ? (
            <span className="open-pill">Open</span>
          ) : null}
        </div>

        {!user ? (
          <div className="auth-prompt">
            <p className="muted-inline">
              Sign in with a fan account to pick upcoming over runs and climb the leaderboard.
            </p>
            <button type="button" className="btn-primary" onClick={onRequireAuth}>
              Sign In to Predict
            </button>
          </div>
        ) : openOver === null ? (
          <div className="empty-card">Final over is underway; next round opens shortly.</div>
        ) : (
          <div className="predict-box">
            <div className="over-banner">
              <div>
                <span className="over-tag">Upcoming Target</span>
                <div className="over-title">
                  Innings {match.currentInnings} · Over {openOver}
                </div>
              </div>
              {existingForOpenOver ? (
                <span className="picked-pill">Locked: {existingForOpenOver.bucket} runs</span>
              ) : (
                <span className="open-pill">
                  {isOffline ? 'Paused offline' : 'Open until 1st ball'}
                </span>
              )}
            </div>

            <div className="bucket-row" role="group" aria-label="Over run range choices">
              {BUCKET_META.map(({ bucket, title, subtitle }) => {
                const isSelected = existingForOpenOver?.bucket === bucket;
                return (
                  <button
                    key={bucket}
                    type="button"
                    aria-pressed={isSelected}
                    className={`bucket-btn ${isSelected ? 'selected' : ''}`}
                    disabled={isOffline || submitting || Boolean(existingForOpenOver)}
                    onClick={() => void handlePredict(bucket)}
                  >
                    <span className="bucket-title">{title}</span>
                    <span className="bucket-sub">
                      {isSelected ? 'Your locked pick' : subtitle}
                    </span>
                  </button>
                );
              })}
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
      </section>

      {user && myPredictions.length > 0 && (
        <section className="panel-card">
          <div className="panel-head">
            <h3>Your Picks</h3>
            <span className="panel-sub">Current Round ({myPredictions.length})</span>
          </div>
          <ul className="mini-list">
            {myPredictions.slice(0, 6).map((p) => (
              <li key={p.id} className="mini-item">
                <div className="mini-item-left">
                  <strong>
                    Inn {p.innings} · Ov {p.over}
                  </strong>
                  <span className="pick-bucket-tag">{p.bucket} runs</span>
                </div>
                <span className={`pred-status pred-${p.status}`}>
                  {p.status === 'settled'
                    ? `+${p.points ?? 0} pts`
                    : p.status === 'void'
                      ? 'Void'
                      : 'Pending'}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="panel-card">
        <div className="panel-head">
          <h3>Round Leaderboard</h3>
          <span className="panel-sub">{leaderboard.length} ranked</span>
        </div>
        {leaderboard.length === 0 ? (
          <div className="empty-card">No points awarded in this round yet.</div>
        ) : (
          <div className="table-wrap">
            <table className="sc-table sc-table-compact">
              <thead>
                <tr>
                  <th>Rank</th>
                  <th>Fan</th>
                  <th>Points</th>
                  <th>Exact</th>
                </tr>
              </thead>
              <tbody>
                {leaderboard.map((row) => (
                  <tr key={row.userId}>
                    <td>
                      <span
                        className={`rank-badge rank-${row.rank <= 3 ? row.rank : 'other'}`}
                        aria-label={`Rank ${row.rank}`}
                      >
                        #{row.rank}
                      </span>
                    </td>
                    <td>
                      <strong>{row.name}</strong>
                    </td>
                    <td>
                      <strong className="pts-highlight">{row.points}</strong>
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
