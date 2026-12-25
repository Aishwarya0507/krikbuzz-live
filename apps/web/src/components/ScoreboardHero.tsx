import { formatBallChip, type FeedBall, type MatchViewInfo } from '../lib/streamReducer.js';

interface ScoreboardHeroProps {
  match: MatchViewInfo;
  balls: FeedBall[];
}

function TeamCrest({ name, active }: { name: string; active: boolean }) {
  const initials = name
    .split(' ')
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return (
    <span className={`team-crest ${active ? 'active' : ''}`} aria-hidden="true">
      {initials}
    </span>
  );
}

export function ScoreboardHero({ match, balls }: ScoreboardHeroProps) {
  const latestBall = balls[balls.length - 1];
  const lastSix = balls.slice(-6);
  const maxOvers = 20;
  const ballsRemaining = Math.max(0, maxOvers * 6 - match.score.legalBalls);
  const runsNeeded = match.score.target
    ? Math.max(0, match.score.target - match.score.runs)
    : null;
  const rrr =
    runsNeeded !== null && ballsRemaining > 0
      ? ((runsNeeded * 6) / ballsRemaining).toFixed(2)
      : null;

  return (
    <section className="match-card" aria-label="Live Match Scoreboard">
      <div className="match-card-header">
        <div className="match-card-meta">
          <span className="match-series">{match.title}</span>
          <span className="match-venue">
            {match.conditions.venue} · {match.conditions.timeContext}
          </span>
        </div>
        <div className="match-badges">
          <span className="innings-pill">Innings {match.currentInnings}</span>
          <span className="badge-demo">Simulated demo</span>
        </div>
      </div>

      <div className="match-card-body">
        <div className="teams-block">
          <div className="team-row">
            <div className="team-identity">
              <TeamCrest name={match.battingTeam} active />
              <div>
                <div className="team-name active">
                  {match.battingTeam} <span className="bat-indicator">BAT</span>
                </div>
                <div className="team-sub">vs {match.bowlingTeam}</div>
              </div>
            </div>

            <div className="score-display">
              <span className="score-runs">
                {match.score.runs}/{match.score.wickets}
              </span>
              <span className="score-overs">({match.score.oversDisplay} ov)</span>
            </div>
          </div>

          <div className="match-stats-strip">
            <div className="stat-chip">
              <span className="stat-label">CRR</span>
              <span className="stat-val">{match.score.runRate}</span>
            </div>
            {match.score.target !== null && match.score.target !== undefined && (
              <>
                <div className="stat-chip">
                  <span className="stat-label">TARGET</span>
                  <span className="stat-val">{match.score.target}</span>
                </div>
                <div className="stat-chip highlight">
                  <span className="stat-label">NEED</span>
                  <span className="stat-val">
                    {runsNeeded} off {ballsRemaining}b
                  </span>
                </div>
                {rrr && (
                  <div className="stat-chip">
                    <span className="stat-label">RRR</span>
                    <span className="stat-val">{rrr}</span>
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        <div className="crease-panel">
          {latestBall ? (
            <div className="crease-grid">
              <div className="crease-item">
                <span className="crease-role">Striker</span>
                <span className="crease-name">{latestBall.striker}*</span>
              </div>
              <div className="crease-item">
                <span className="crease-role">Non-Striker</span>
                <span className="crease-name">{latestBall.nonStriker}</span>
              </div>
              <div className="crease-item">
                <span className="crease-role">Bowler</span>
                <span className="crease-name">{latestBall.bowler}</span>
              </div>
            </div>
          ) : (
            <div className="muted-inline" style={{ fontSize: '0.84rem' }}>
              Waiting for opening delivery...
            </div>
          )}

          <div className="chips-row" aria-label="Last six deliveries">
            <span className="chips-label">Last 6</span>
            {lastSix.length === 0 ? (
              <span className="muted-inline">—</span>
            ) : (
              lastSix.map((b) => {
                const chip = formatBallChip(b);
                return (
                  <span
                    key={b.seq}
                    className={`ball-chip chip-${chip.tone}`}
                    title={`Ball #${b.seq}`}
                  >
                    {chip.label}
                  </span>
                );
              })
            )}
          </div>
        </div>
      </div>

      <div className="match-card-footer">
        <span>{match.conditions.pitch}</span>
        <span>{match.conditions.weather}</span>
      </div>
    </section>
  );
}
