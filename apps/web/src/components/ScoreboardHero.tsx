import NumberFlow from '@number-flow/react';
import { useAutoAnimate } from '@formkit/auto-animate/react';
import { formatBallChip, type FeedBall, type MatchViewInfo } from '../lib/streamReducer.js';
import { MapPinIcon } from './Icons.js';
import { PlayerAvatar } from './PlayerAvatar.js';

interface ScoreboardHeroProps {
  match: MatchViewInfo;
  balls: FeedBall[];
  manualOffline?: boolean;
  onToggleOffline?: () => void;
}

function getTeamAbbr(name: string): string {
  const words = name.trim().split(/\s+/);
  if (words.length >= 2) {
    return `${words[0][0]}${words[1][0]}`.toUpperCase();
  }
  return name.slice(0, 2).toUpperCase();
}

export function ScoreboardHero({
  match,
  balls,
  manualOffline = false,
  onToggleOffline
}: ScoreboardHeroProps) {
  const [chipsRef] = useAutoAnimate<HTMLDivElement>({ duration: 220 });
  const latestBall = balls[balls.length - 1];
  const inningsBalls = balls.filter((b) => b.innings === match.currentInnings);

  const currentOverNum = latestBall
    ? latestBall.over
    : Math.floor(match.score.legalBalls / 6) + 1;
  const currentOverBalls = inningsBalls.filter((b) => b.over === currentOverNum);
  const currentOverRuns = currentOverBalls.reduce((s, b) => s + b.batterRuns + b.extrasRuns, 0);
  const legalInOver = currentOverBalls.filter((b) => b.isLegal).length;
  const emptySlots = Math.max(0, 6 - legalInOver);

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
  const crrNum = Number.parseFloat(match.score.runRate) || 0;
  const projectedScore = Math.round(crrNum * 20);

  return (
    <section className="hero-scoreboard" aria-label="Live Match Overview">
      <img
        src="/images/stadium-hero.jpg"
        alt=""
        className="hero-scoreboard-bg"
        aria-hidden="true"
      />
      <div className="hero-scoreboard-overlay" aria-hidden="true" />

      {/* Top Meta Row */}
      <div className="hs-top-row">
        <div className="hs-meta-left">
          <span className="hs-live-pill">
            <span className="hs-live-dot" aria-hidden="true" />
            LIVE
          </span>
          <span className="hs-meta-text">
            T20 · Demo · {match.currentInnings === 1 ? '1st innings' : '2nd innings'}
          </span>
        </div>
        <div className="hs-meta-right">
          <span className="hs-venue">
            <MapPinIcon className="icon-sm" />
            {match.conditions.venue}
          </span>
          {onToggleOffline && (
            <button type="button" className="hs-pause-btn" onClick={onToggleOffline}>
              {manualOffline ? 'Resume' : 'Test Disconnect'}
            </button>
          )}
        </div>
      </div>

      {/* Centerpiece VS Matchup */}
      <div className="hs-matchup">
        <div className="hs-team hs-team-left">
          <div className="hs-crest hs-crest-bat" aria-hidden="true">
            {getTeamAbbr(match.battingTeam)}
          </div>
          <div className="hs-team-info">
            <div className="hs-team-name">{match.battingTeam}</div>
            <div className="hs-score-line">
              <span className="hs-score-big">
                <NumberFlow value={match.score.runs} />/<NumberFlow value={match.score.wickets} />
              </span>
              <span className="hs-overs">({match.score.oversDisplay})</span>
            </div>
          </div>
        </div>

        <div className="hs-vs" aria-hidden="true">
          vs
        </div>

        <div className="hs-team hs-team-right">
          <div className="hs-team-info hs-team-info-right">
            <div className="hs-team-name hs-team-muted">{match.bowlingTeam}</div>
            <div className="hs-target-text">
              {match.score.target !== null && match.score.target !== undefined
                ? `Target ${match.score.target}`
                : 'Yet to bat'}
            </div>
          </div>
          <div className="hs-crest hs-crest-bowl" aria-hidden="true">
            {getTeamAbbr(match.bowlingTeam)}
          </div>
        </div>
      </div>

      {/* Center Rate Line */}
      <div className="hs-rate-line">
        <span>
          CRR <strong>{match.score.runRate}</strong>
        </span>
        <span className="hs-rate-sep">·</span>
        {runsNeeded !== null ? (
          <span>
            Need <strong>{runsNeeded}</strong> off {ballsRemaining}b (RRR {reqRate ?? '—'})
          </span>
        ) : (
          <span>
            Projected <strong>{projectedScore}</strong>
          </span>
        )}
      </div>

      {/* Active Players Strip */}
      {latestBall && (
        <div className="hs-crease-row">
          <div className="hs-player-chip">
            <PlayerAvatar name={latestBall.striker} size="sm" />
            <span className="hs-role">BAT*</span>
            <span className="hs-pname">{latestBall.striker}</span>
            <strong className="hs-pfig">
              {strikerStat ? `${strikerStat.runs} (${strikerStat.balls})` : '0 (0)'}
            </strong>
          </div>
          <div className="hs-player-chip">
            <PlayerAvatar name={latestBall.nonStriker} size="sm" />
            <span className="hs-role">BAT</span>
            <span className="hs-pname">{latestBall.nonStriker}</span>
            <strong className="hs-pfig">
              {nonStrikerStat ? `${nonStrikerStat.runs} (${nonStrikerStat.balls})` : '0 (0)'}
            </strong>
          </div>
          <div className="hs-player-chip">
            <PlayerAvatar name={latestBall.bowler} size="sm" />
            <span className="hs-role hs-role-bowl">BOWL</span>
            <span className="hs-pname">{latestBall.bowler}</span>
            <strong className="hs-pfig">
              {bowlerStat
                ? `${bowlerStat.wickets}-${bowlerStat.runs} (${Math.floor(bowlerStat.legalBalls / 6)}.${bowlerStat.legalBalls % 6})`
                : '0-0 (0.0)'}
            </strong>
          </div>
        </div>
      )}

      {/* Dark Bottom Bar: This over + 6 ball slots */}
      <div className="hs-bottom-bar">
        <div className="hs-over-left">
          <span className="hs-over-label">This over</span>
          <div className="hs-ball-slots" ref={chipsRef}>
            {currentOverBalls.map((b) => {
              const chip = formatBallChip(b);
              return (
                <span
                  key={b.seq}
                  className={`hs-ball hs-ball-${chip.tone}`}
                  title={`Ov ${b.over - 1}.${b.ballInOver} (#${b.seq})`}
                >
                  {chip.label}
                </span>
              );
            })}
            {Array.from({ length: emptySlots }).map((_, idx) => (
              <span key={`empty_${idx}`} className="hs-ball-empty" aria-hidden="true" />
            ))}
          </div>
          <span className="hs-over-runs">{currentOverRuns} runs</span>
        </div>

        <div className="hs-over-right">
          <span>
            Seq <strong>#{match.lastSeq}</strong>
          </span>
        </div>
      </div>
    </section>
  );
}
