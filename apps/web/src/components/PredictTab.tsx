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

const BUCKET_OPTIONS: Array<{ bucket: PredictionBucket; title: string; subtitle: string }> = [
  { bucket: '0-5', title: '0–5 runs', subtitle: 'Tight over' },
  { bucket: '6-10', title: '6–10 runs', subtitle: 'Balanced over' },
  { bucket: '11+', title: '11+ runs', subtitle: 'Big over' }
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
    <div className="tab-panel stack-gap">
      <section className="panel-card">
        <div className="card-head">
          <div>
            <h3>Predict Upcoming Over</h3>
            <p className="muted-inline" style={{ fontSize: '0.82rem', margin: '0.15rem 0 0' }}>
              Exact = <strong>10 pts</strong> · Adjacent = <strong>3 pts</strong> · Locks on 1st ball
            </p>
          </div>
          {openOver !== null && (
            <span className="innings-pill">
              Inn {match.currentInnings} · Ov {openOver}
            </span>
          )}
        </div>

        {!user ? (
          <div className="auth-prompt-card">
            <p className="muted-inline" style={{ margin: '0 0 0.75rem' }}>
              Sign in with a fan account to submit over predictions and climb the round leaderboard.
            </p>
            <button type="button" className="btn-primary" onClick={onRequireAuth}>
              Sign In to Predict
            </button>
          </div>
        ) : openOver === null ? (
          <div className="empty-card">Final over is underway; next round opens shortly.</div>
        ) : (
          <div className="predict-box">
            {existingForOpenOver && (
              <div className="picked-banner">
                <span>Your pick for Over {openOver}:</span>
                <span className="picked-pill">{existingForOpenOver.bucket} runs</span>
              </div>
            )}

            <div className="bucket-row">
              {BUCKET_OPTIONS.map(({ bucket, title, subtitle }) => (
                <button
                  key={bucket}
                  type="button"
                  className={`bucket-btn ${existingForOpenOver?.bucket === bucket ? 'selected' : ''}`}
                  disabled={isOffline || submitting || Boolean(existingForOpenOver)}
                  onClick={() => void handlePredict(bucket)}
                >
                  <span className="bucket-title">{title}</span>
                  <span className="bucket-sub">{subtitle}</span>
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
      </section>

      {user && myPredictions.length > 0 && (
        <section className="panel-card">
          <div className="card-head">
            <h3>Your Picks (Current Round)</h3>
            <span className="muted-inline" style={{ fontSize: '0.8rem' }}>
              {myPredictions.length} submitted
            </span>
          </div>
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
        </section>
      )}

      <section className="panel-card">
        <div className="card-head">
          <h3>Round Leaderboard</h3>
          <span className="muted-inline" style={{ fontSize: '0.8rem' }}>
            Live rankings
          </span>
        </div>
        {leaderboard.length === 0 ? (
          <div className="empty-card">No points awarded in this round yet.</div>
        ) : (
          <div className="table-wrap">
            <table className="sc-table">
              <thead>
                <tr>
                  <th>Rank</th>
                  <th>Fan</th>
                  <th className="num">Points</th>
                  <th className="num">Exact</th>
                </tr>
              </thead>
              <tbody>
                {leaderboard.map((row) => (
                  <tr key={row.userId}>
                    <td>
                      <span className={`rank-badge rank-${row.rank <= 3 ? row.rank : 'other'}`}>
                        #{row.rank}
                      </span>
                    </td>
                    <td>{row.name}</td>
                    <td className="num">
                      <strong>{row.points}</strong>
                    </td>
                    <td className="num">{row.exactPredictions}</td>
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
