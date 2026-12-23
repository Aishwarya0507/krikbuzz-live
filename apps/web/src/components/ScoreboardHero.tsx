import { formatBallChip, type FeedBall, type MatchViewInfo } from '../lib/streamReducer.js';

interface ScoreboardHeroProps {
  match: MatchViewInfo;
  balls: FeedBall[];
}

export function ScoreboardHero({ match, balls }: ScoreboardHeroProps) {
  const latestBall = balls[balls.length - 1];
  const lastSix = balls.slice(-6);

  return (
    <section className="hero-card" aria-label="Live Match Scoreboard">
      <div className="hero-top">
        <div>
          <p className="hero-meta">
            {match.teamA} vs {match.teamB} · Innings {match.currentInnings}
          </p>
          <p className="hero-venue">
            {match.conditions.venue} · {match.conditions.timeContext}
          </p>
          <p className="hero-conditions">
            {match.conditions.pitch} · {match.conditions.weather}
          </p>
        </div>
        <span className="badge-demo">Simulated demo</span>
      </div>

      <div className="score-row">
        <div>
          <div className="batting-team">{match.battingTeam}</div>
          <div className="score-big">
            {match.score.runs}/{match.score.wickets}
            <span className="overs-big"> ({match.score.oversDisplay} ov)</span>
          </div>
        </div>
        <div className="rates-col">
          <div>
            CRR: <strong>{match.score.runRate}</strong>
          </div>
          {match.score.target && (
            <div className="target-line">
              Target: <strong>{match.score.target}</strong> · Need{' '}
              <strong>{Math.max(0, match.score.target - match.score.runs)}</strong>
            </div>
          )}
        </div>
      </div>

      {latestBall && (
        <div className="players-strip">
          <span>
            Bat: <strong>{latestBall.striker}*</strong> &amp; {latestBall.nonStriker}
          </span>
          <span>
            Bowl: <strong>{latestBall.bowler}</strong>
          </span>
        </div>
      )}

      <div className="chips-row" aria-label="Last six deliveries">
        <span className="chips-label">Recent:</span>
        {lastSix.length === 0 ? (
          <span className="muted-inline">No balls yet</span>
        ) : (
          lastSix.map((b) => {
            const chip = formatBallChip(b);
            return (
              <span key={b.seq} className={`ball-chip chip-${chip.tone}`} title={`Ball #${b.seq}`}>
                {chip.label}
              </span>
            );
          })
        )}
      </div>
    </section>
  );
}
