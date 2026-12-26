import NumberFlow from '@number-flow/react';
import { useAutoAnimate } from '@formkit/auto-animate/react';
import { formatBallChip, type FeedBall, type MatchViewInfo } from '../lib/streamReducer.js';
import { MapPinIcon } from './Icons.js';
import { PlayerAvatar } from './PlayerAvatar.js';

interface ScoreboardHeroProps {
  match: MatchViewInfo;
  balls: FeedBall[];
}

function getTeamAbbr(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) {
    return `${parts[0]![0] ?? ''}${parts[1]![0] ?? ''}`.toUpperCase();
  }
  return name.slice(0, 2).toUpperCase();
}

export function ScoreboardHero({ match, balls }: ScoreboardHeroProps) {
  const [chipsRef] = useAutoAnimate<HTMLDivElement>({ duration: 220 });
  const latestBall = balls[balls.length - 1];
  const inningsBalls = balls.filter((b) => b.innings === match.currentInnings);

  const currentOverNum = latestBall
    ? latestBall.over
    : Math.floor(match.score.legalBalls / 6) + 1;
  const currentOverBalls = inningsBalls.filter((b) => b.over === currentOverNum);
  const recentBalls = currentOverBalls.length > 0 ? currentOverBalls : inningsBalls.slice(-6);

  const batterStats = new Map<string, { runs: number; balls: number }>();
  const bowlerStats = new Map<string, { legalBalls: number; runs: number; wickets: number }>();

  for (const b of inningsBalls) {
    const bat = batterStats.get(b.striker) ?? { runs: 0, balls: 0 };
    if (b.extrasType !== 'wide') bat.balls += 1;
    bat.runs += b.batterRuns;
    batterStats.set(b.striker, bat);

    const bowl = bowlerStats.get(b.bowler) ?? { legalBalls: 0, runs: 0, wickets: 0 };
    if (b.isLegal) bowl.legalBalls += 1;
    if (b.extrasType !== 'bye' && b.extrasType !== 'leg_bye') {
      bowl.runs += b.batterRuns + b.extrasRuns;
    }
    if (b.dismissalType !== 'none' && b.dismissalType !== 'run_out') {
      bowl.wickets += 1;
    }
    bowlerStats.set(b.bowler, bowl);
  }

  const strikerStat = latestBall ? batterStats.get(latestBall.striker) : undefined;
  const nonStrikerStat = latestBall ? batterStats.get(latestBall.nonStriker) : undefined;
  const bowlerStat = latestBall ? bowlerStats.get(latestBall.bowler) : undefined;

  const ballsRemaining = Math.max(0, 120 - match.score.legalBalls);
  const runsNeeded =
    match.score.target !== null && match.score.target !== undefined
      ? Math.max(0, match.score.target - match.score.runs)
      : null;
  const reqRate =
    runsNeeded !== null && ballsRemaining > 0
      ? ((runsNeeded * 6) / ballsRemaining).toFixed(2)
      : null;

  const phaseLabel =
    currentOverNum <= 6 ? 'Powerplay' : currentOverNum <= 15 ? 'Middle Overs' : 'Death Overs';

  return (
    <section className="match-card" aria-label="Live Match Overview">
      {/* Top Meta Bar */}
      <div className="mc-header">
        <div className="mc-meta-left">
          <span className="mc-live-pill">
            <span className="mc-live-dot" aria-hidden="true" />
            LIVE · INNINGS {match.currentInnings}
          </span>
          <span className="mc-venue">
            <MapPinIcon className="icon-sm" />
            {match.conditions.venue} · {match.conditions.timeContext}
          </span>
        </div>
        <span className="badge-demo">Simulated demo</span>
      </div>

      {/* Matchup & Primary Score */}
      <div className="mc-main">
        <div className="mc-teams-col">
          <div className="mc-team-line mc-team-active">
            <div className="mc-team-identity">
              <span className="team-crest crest-batting" aria-hidden="true">
                {getTeamAbbr(match.battingTeam)}
              </span>
              <div>
                <div className="mc-team-name">
                  {match.battingTeam} <span className="mc-bat-tag">Batting</span>
                </div>
                <div className="mc-phase-sub">{phaseLabel}</div>
              </div>
            </div>
            <div className="mc-score-readout">
              <span className="mc-runs">
                <NumberFlow value={match.score.runs} />/<NumberFlow value={match.score.wickets} />
              </span>
              <span className="mc-overs">({match.score.oversDisplay} ov)</span>
            </div>
          </div>

          <div className="mc-team-line mc-team-bowling">
            <div className="mc-team-identity">
              <span className="team-crest crest-bowling" aria-hidden="true">
                {getTeamAbbr(match.bowlingTeam)}
              </span>
              <div className="mc-team-name-muted">{match.bowlingTeam}</div>
            </div>
            <div className="mc-bowling-status">
              {match.score.target !== null && match.score.target !== undefined
                ? `Target ${match.score.target}`
                : 'Bowling'}
            </div>
          </div>
        </div>

        {/* Key Match Stats */}
        <div className="mc-stats-grid">
          <div className="mc-stat-box">
            <span className="mc-stat-label">CRR</span>
            <span className="mc-stat-val">{match.score.runRate}</span>
          </div>
          {runsNeeded !== null && (
            <div className="mc-stat-box mc-stat-chase">
              <span className="mc-stat-label">Need</span>
              <span className="mc-stat-val">
                {runsNeeded} off {ballsRemaining}b
              </span>
            </div>
          )}
          {reqRate !== null && (
            <div className="mc-stat-box">
              <span className="mc-stat-label">RRR</span>
              <span className="mc-stat-val">{reqRate}</span>
            </div>
          )}
          <div className="mc-stat-box">
            <span className="mc-stat-label">Status</span>
            <span className="mc-stat-val" style={{ textTransform: 'capitalize' }}>
              {match.status.replace('_', ' ')}
            </span>
          </div>
        </div>
      </div>

      {/* Active Batters & Bowler */}
      {latestBall && (
        <div className="mc-crease-grid">
          <div className="mc-player-pill">
            <PlayerAvatar name={latestBall.striker} size="md" />
            <span className="mc-role-tag role-bat">BAT*</span>
            <span className="mc-player-name">{latestBall.striker}</span>
            <span className="mc-player-fig">
              {strikerStat ? `${strikerStat.runs} (${strikerStat.balls})` : '0 (0)'}
            </span>
          </div>
          <div className="mc-player-pill">
            <PlayerAvatar name={latestBall.nonStriker} size="md" />
            <span className="mc-role-tag role-bat">BAT</span>
            <span className="mc-player-name">{latestBall.nonStriker}</span>
            <span className="mc-player-fig">
              {nonStrikerStat ? `${nonStrikerStat.runs} (${nonStrikerStat.balls})` : '0 (0)'}
            </span>
          </div>
          <div className="mc-player-pill">
            <PlayerAvatar name={latestBall.bowler} size="md" />
            <span className="mc-role-tag role-bowl">BOWL</span>
            <span className="mc-player-name">{latestBall.bowler}</span>
            <span className="mc-player-fig">
              {bowlerStat
                ? `${bowlerStat.wickets}-${bowlerStat.runs} (${Math.floor(bowlerStat.legalBalls / 6)}.${bowlerStat.legalBalls % 6})`
                : '0-0 (0.0)'}
            </span>
          </div>
        </div>
      )}

      {/* Over Timeline + Stored Conditions */}
      <div className="mc-footer-row">
        <div className="mc-over-strip" aria-label={`Over ${currentOverNum} deliveries`}>
          <span className="mc-over-label">Over {currentOverNum}:</span>
          <div className="mc-chips" ref={chipsRef}>
            {recentBalls.length === 0 ? (
              <span className="muted-inline">Waiting for first ball</span>
            ) : (
              recentBalls.map((b) => {
                const chip = formatBallChip(b);
                return (
                  <span
                    key={b.seq}
                    className={`ball-chip chip-${chip.tone}`}
                    title={`Ov ${b.over - 1}.${b.ballInOver} (#${b.seq})`}
                  >
                    {chip.label}
                  </span>
                );
              })
            )}
          </div>
        </div>

        <div className="mc-conditions-bar">
          <span>{match.conditions.pitch}</span>
          <span aria-hidden="true">·</span>
          <span>{match.conditions.weather}</span>
        </div>
      </div>
    </section>
  );
}
