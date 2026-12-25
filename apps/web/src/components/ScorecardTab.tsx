import type { FeedBall } from '../lib/streamReducer.js';

interface ScorecardTabProps {
  balls: FeedBall[];
  currentInnings: number;
}

export function ScorecardTab({ balls, currentInnings }: ScorecardTabProps) {
  const inningsBalls = balls.filter((b) => b.innings === currentInnings);

  const batters = new Map<
    string,
    { runs: number; balls: number; fours: number; sixes: number; out: string | null }
  >();
  const bowlers = new Map<
    string,
    { legalBalls: number; runs: number; wickets: number }
  >();

  let totalRuns = 0;
  let totalWickets = 0;
  let legalBalls = 0;
  let extrasTotal = 0;
  let foursTotal = 0;
  let sixesTotal = 0;

  for (const b of inningsBalls) {
    totalRuns += b.batterRuns + b.extrasRuns;
    extrasTotal += b.extrasRuns;
    if (b.isLegal) legalBalls += 1;
    if (b.dismissalType !== 'none') totalWickets += 1;
    if (b.batterRuns === 4) foursTotal += 1;
    if (b.batterRuns === 6) sixesTotal += 1;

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

  const windowOvers = `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`;
  const windowRunRate = legalBalls > 0 ? ((totalRuns * 6) / legalBalls).toFixed(2) : '0.00';

  return (
    <div className="tab-panel scorecard-stack">
      {inningsBalls.length === 0 ? (
        <div className="empty-card">No deliveries recorded yet for Innings {currentInnings}.</div>
      ) : (
        <>
          <div className="kpi-grid" aria-label="Innings summary statistics">
            <div className="kpi-card">
              <span className="kpi-label">Window Score</span>
              <strong className="kpi-value">
                {totalRuns}/{totalWickets}
              </strong>
              <span className="kpi-sub">{windowOvers} ov</span>
            </div>
            <div className="kpi-card">
              <span className="kpi-label">Run Rate</span>
              <strong className="kpi-value">{windowRunRate}</strong>
              <span className="kpi-sub">runs/ov</span>
            </div>
            <div className="kpi-card">
              <span className="kpi-label">Boundaries</span>
              <strong className="kpi-value">
                {foursTotal}×4 · {sixesTotal}×6
              </strong>
              <span className="kpi-sub">recent window</span>
            </div>
            <div className="kpi-card">
              <span className="kpi-label">Extras</span>
              <strong className="kpi-value">{extrasTotal}</strong>
              <span className="kpi-sub">wd/nb/b/lb</span>
            </div>
          </div>

          <section className="panel-card">
            <div className="card-head">
              <h3>Batting · Innings {currentInnings}</h3>
              <span className="muted-inline" style={{ fontSize: '0.78rem' }}>
                Recent {inningsBalls.length} balls
              </span>
            </div>
            <div className="table-wrap">
              <table className="sc-table">
                <thead>
                  <tr>
                    <th>Batter</th>
                    <th className="num">R</th>
                    <th className="num">B</th>
                    <th className="num">4s</th>
                    <th className="num">6s</th>
                    <th className="num">SR</th>
                  </tr>
                </thead>
                <tbody>
                  {[...batters.entries()].map(([name, st]) => {
                    const sr = st.balls > 0 ? ((st.runs * 100) / st.balls).toFixed(1) : '0.0';
                    return (
                      <tr key={name}>
                        <td>
                          <div className="player-cell">
                            <span>{name}</span>
                            {st.out ? (
                              <span className="out-note">{st.out}</span>
                            ) : (
                              <span className="not-out-badge">not out</span>
                            )}
                          </div>
                        </td>
                        <td className="num">
                          <strong>{st.runs}</strong>
                        </td>
                        <td className="num">{st.balls}</td>
                        <td className="num">{st.fours}</td>
                        <td className="num">{st.sixes}</td>
                        <td className="num">{sr}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          <section className="panel-card">
            <div className="card-head">
              <h3>Bowling · Innings {currentInnings}</h3>
            </div>
            <div className="table-wrap">
              <table className="sc-table">
                <thead>
                  <tr>
                    <th>Bowler</th>
                    <th className="num">O</th>
                    <th className="num">R</th>
                    <th className="num">W</th>
                    <th className="num">ECO</th>
                  </tr>
                </thead>
                <tbody>
                  {[...bowlers.entries()].map(([name, st]) => {
                    const eco =
                      st.legalBalls > 0 ? ((st.runs * 6) / st.legalBalls).toFixed(2) : '0.00';
                    return (
                      <tr key={name}>
                        <td>{name}</td>
                        <td className="num">
                          {Math.floor(st.legalBalls / 6)}.{st.legalBalls % 6}
                        </td>
                        <td className="num">{st.runs}</td>
                        <td className="num">
                          <strong>{st.wickets}</strong>
                        </td>
                        <td className="num">{eco}</td>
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
