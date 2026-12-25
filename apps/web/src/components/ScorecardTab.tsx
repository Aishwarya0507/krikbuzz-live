import type { FeedBall, MatchViewInfo } from '../lib/streamReducer.js';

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

  for (const b of inningsBalls) {
    if (b.batterRuns === 4) foursTotal += 1;
    if (b.batterRuns === 6) sixesTotal += 1;
    extrasTotal += b.extrasRuns;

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

  return (
    <div className="tab-panel scorecard-stack">
      {match && (
        <div className="sc-summary-grid">
          <div className="sc-stat-card sc-stat-primary">
            <span className="sc-stat-label">Innings {currentInnings} Score</span>
            <strong className="sc-stat-value">
              {match.score.runs}/{match.score.wickets}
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
            <span className="sc-stat-sub">Recent window</span>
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
          <section className="panel-card">
            <div className="panel-head">
              <h3>Batting</h3>
              <span className="panel-sub">{match?.battingTeam ?? `Innings ${currentInnings}`}</span>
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
                    return (
                      <tr key={name}>
                        <td>
                          <strong>{name}</strong>{' '}
                          {st.out ? (
                            <span className="out-note">({st.out})</span>
                          ) : (
                            <span className="not-out">*</span>
                          )}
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
              <h3>Bowling</h3>
              <span className="panel-sub">{match?.bowlingTeam ?? 'Attack'}</span>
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
                    return (
                      <tr key={name}>
                        <td>
                          <strong>{name}</strong>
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
