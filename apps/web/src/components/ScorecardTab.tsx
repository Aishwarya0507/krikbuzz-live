import NumberFlow from '@number-flow/react';
import { motion } from 'framer-motion';
import type { FeedBall, MatchViewInfo } from '../lib/streamReducer.js';
import { PlayerAvatar } from './PlayerAvatar.js';

interface ScorecardTabProps {
  balls: FeedBall[];
  currentInnings: number;
  match?: MatchViewInfo;
}

export function ScorecardTab({ balls, currentInnings, match }: ScorecardTabProps) {
  const inningsBalls = balls.filter((b) => b.innings === currentInnings);

  const batters = new Map<
    string,
    { runs: number; balls: number; fours: number; sixes: number; out: string | null }
  >();
  const bowlers = new Map<string, { legalBalls: number; runs: number; wickets: number }>();

  let foursTotal = 0;
  let sixesTotal = 0;
  let extrasTotal = 0;
  const overTotals = new Map<number, { runs: number; wickets: number }>();

  for (const b of inningsBalls) {
    if (b.batterRuns === 4) foursTotal += 1;
    if (b.batterRuns === 6) sixesTotal += 1;
    extrasTotal += b.extrasRuns;

    const ov = overTotals.get(b.over) ?? { runs: 0, wickets: 0 };
    ov.runs += b.batterRuns + b.extrasRuns;
    if (b.dismissalType !== 'none') ov.wickets += 1;
    overTotals.set(b.over, ov);

    const bat = batters.get(b.striker) ?? { runs: 0, balls: 0, fours: 0, sixes: 0, out: null };
    if (b.extrasType !== 'wide') bat.balls += 1;
    bat.runs += b.batterRuns;
    if (b.batterRuns === 4) bat.fours += 1;
    if (b.batterRuns === 6) bat.sixes += 1;
    batters.set(b.striker, bat);

    if (b.dismissalType !== 'none' && b.dismissedPlayer) {
      const outBat = batters.get(b.dismissedPlayer) ?? {
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        out: null
      };
      outBat.out = b.dismissalType.replace('_', ' ');
      batters.set(b.dismissedPlayer, outBat);
    }

    const bowl = bowlers.get(b.bowler) ?? { legalBalls: 0, runs: 0, wickets: 0 };
    if (b.isLegal) bowl.legalBalls += 1;
    if (b.extrasType !== 'bye' && b.extrasType !== 'leg_bye') {
      bowl.runs += b.batterRuns + b.extrasRuns;
    }
    if (b.dismissalType !== 'none' && b.dismissalType !== 'run_out') {
      bowl.wickets += 1;
    }
    bowlers.set(b.bowler, bowl);
  }

  const overEntries = [...overTotals.entries()].sort((a, b) => a[0] - b[0]);
  const maxOverRuns = Math.max(12, ...overEntries.map(([, v]) => v.runs));
  const latestInningsBall = inningsBalls[inningsBalls.length - 1];
  const activeStriker = latestInningsBall?.striker;
  const activeNonStriker = latestInningsBall?.nonStriker;
  const activeBowler = latestInningsBall?.bowler;

  return (
    <div className="tab-panel scorecard-stack">
      {match && (
        <div className="sc-summary-grid">
          <div className="sc-stat-card sc-stat-primary">
            <span className="sc-stat-label">Innings {currentInnings} Score</span>
            <strong className="sc-stat-value">
              <NumberFlow value={match.score.runs} />/<NumberFlow value={match.score.wickets} />
            </strong>
            <span className="sc-stat-sub">{match.score.oversDisplay} overs</span>
          </div>
          <div className="sc-stat-card">
            <span className="sc-stat-label">Run Rate</span>
            <strong className="sc-stat-value">{match.score.runRate}</strong>
            <span className="sc-stat-sub">Runs / over</span>
          </div>
          <div className="sc-stat-card">
            <span className="sc-stat-label">Boundaries</span>
            <strong className="sc-stat-value">
              {foursTotal}×4 · {sixesTotal}×6
            </strong>
            <span className="sc-stat-sub">Recent window ({inningsBalls.length} balls)</span>
          </div>
          <div className="sc-stat-card">
            <span className="sc-stat-label">Extras</span>
            <strong className="sc-stat-value">{extrasTotal}</strong>
            <span className="sc-stat-sub">Recent window</span>
          </div>
        </div>
      )}

      {inningsBalls.length === 0 ? (
        <div className="empty-card">No deliveries recorded yet for this innings.</div>
      ) : (
        <>
          {overEntries.length > 0 && (
            <section className="panel-card" aria-label="Runs per over chart">
              <div className="panel-head">
                <div>
                  <h3>Runs Per Over</h3>
                  <span className="panel-sub">
                    Recent {overEntries.length} over(s) · Max scale {maxOverRuns}
                  </span>
                </div>
                <div className="chart-legend" aria-label="Chart legend">
                  <span className="legend-item">
                    <span className="legend-swatch swatch-runs" aria-hidden="true" />
                    Runs
                  </span>
                  <span className="legend-item">
                    <span className="legend-swatch swatch-wicket" aria-hidden="true" />
                    Wicket over
                  </span>
                </div>
              </div>
              <div className="manhattan-chart">
                {overEntries.map(([overNum, stat]) => {
                  const heightPct = Math.max(8, Math.round((stat.runs / maxOverRuns) * 100));
                  return (
                    <div
                      key={overNum}
                      className="mh-col"
                      title={`Over ${overNum}: ${stat.runs} runs, ${stat.wickets} wicket(s)`}
                    >
                      <span className="mh-val">{stat.runs}</span>
                      <div className="mh-bar-track">
                        <motion.div
                          className={`mh-bar ${stat.wickets > 0 ? 'mh-bar-wicket' : ''}`}
                          initial={{ height: 0 }}
                          animate={{ height: `${heightPct}%` }}
                          transition={{ duration: 0.38, ease: 'easeOut' }}
                        >
                          {stat.wickets > 0 && (
                            <span className="mh-wkt-dot" aria-label={`${stat.wickets} wicket`}>
                              W
                            </span>
                          )}
                        </motion.div>
                      </div>
                      <span className="mh-over">Ov {overNum}</span>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          <section className="panel-card">
            <div className="panel-head">
              <div>
                <h3>Batting</h3>
                <span className="panel-sub">
                  {match?.battingTeam ?? `Innings ${currentInnings}`} · Recent window
                </span>
              </div>
              <span className="rule-badge">Active marked</span>
            </div>
            <div className="table-wrap">
              <table className="sc-table">
                <thead>
                  <tr>
                    <th>Batter</th>
                    <th>R</th>
                    <th>B</th>
                    <th>4s</th>
                    <th>6s</th>
                    <th>SR</th>
                  </tr>
                </thead>
                <tbody>
                  {[...batters.entries()].map(([name, st]) => {
                    const sr = st.balls > 0 ? ((st.runs * 100) / st.balls).toFixed(1) : '0.0';
                    const isStriker = !st.out && activeStriker === name;
                    const isNonStriker = !st.out && activeNonStriker === name;
                    return (
                      <tr key={name} className={isStriker || isNonStriker ? 'row-active' : ''}>
                        <td>
                          <div className="player-cell">
                            <PlayerAvatar name={name} size="sm" />
                            <strong>{name}</strong>
                            {isStriker && <span className="active-tag tag-strike">BAT*</span>}
                            {isNonStriker && <span className="active-tag tag-crease">BAT</span>}
                          </div>
                          <div className="dismissal-sub">
                            {st.out ? `out (${st.out})` : 'not out'}
                          </div>
                        </td>
                        <td>
                          <strong>{st.runs}</strong>
                        </td>
                        <td>{st.balls}</td>
                        <td>{st.fours}</td>
                        <td>{st.sixes}</td>
                        <td>{sr}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          <section className="panel-card">
            <div className="panel-head">
              <div>
                <h3>Bowling</h3>
                <span className="panel-sub">
                  {match?.bowlingTeam ?? 'Attack'} · Recent window
                </span>
              </div>
            </div>
            <div className="table-wrap">
              <table className="sc-table">
                <thead>
                  <tr>
                    <th>Bowler</th>
                    <th>O</th>
                    <th>R</th>
                    <th>W</th>
                    <th>Econ</th>
                  </tr>
                </thead>
                <tbody>
                  {[...bowlers.entries()].map(([name, st]) => {
                    const econ =
                      st.legalBalls > 0 ? ((st.runs * 6) / st.legalBalls).toFixed(2) : '0.00';
                    const isCurrentBowler = activeBowler === name;
                    return (
                      <tr key={name} className={isCurrentBowler ? 'row-active' : ''}>
                        <td>
                          <div className="player-cell">
                            <PlayerAvatar name={name} size="sm" />
                            <strong>{name}</strong>
                            {isCurrentBowler && <span className="active-tag tag-bowl">BOWL</span>}
                          </div>
                        </td>
                        <td>
                          {Math.floor(st.legalBalls / 6)}.{st.legalBalls % 6}
                        </td>
                        <td>{st.runs}</td>
                        <td>
                          <strong>{st.wickets}</strong>
                        </td>
                        <td>{econ}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
