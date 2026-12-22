import type { FeedBall } from '../lib/streamReducer.js';

interface ScorecardTabProps {
  balls: FeedBall[];
  currentInnings: number;
}

export function ScorecardTab({ balls, currentInnings }: ScorecardTabProps) {
  const inningsBalls = balls.filter((b) => b.innings === currentInnings);

  const batters = new Map<string, { runs: number; balls: number; fours: number; sixes: number; out: string | null }>();
  const bowlers = new Map<string, { legalBalls: number; runs: number; wickets: number }>();

  for (const b of inningsBalls) {
    const bat = batters.get(b.striker) ?? { runs: 0, balls: 0, fours: 0, sixes: 0, out: null };
    if (b.extrasType !== 'wide') bat.balls += 1;
    bat.runs += b.batterRuns;
    if (b.batterRuns === 4) bat.fours += 1;
    if (b.batterRuns === 6) bat.sixes += 1;
    batters.set(b.striker, bat);

    if (b.dismissalType !== 'none' && b.dismissedPlayer) {
      const outBat = batters.get(b.dismissedPlayer) ?? { runs: 0, balls: 0, fours: 0, sixes: 0, out: null };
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
    <div className="tab-panel">
      <h3>Innings {currentInnings} Scorecard (Recent Window)</h3>
      {inningsBalls.length === 0 ? (
        <div className="empty-card">No deliveries recorded yet for this innings.</div>
      ) : (
        <>
          <div className="table-wrap">
            <table className="sc-table">
              <thead>
                <tr>
                  <th>Batter</th>
                  <th>R</th>
                  <th>B</th>
                  <th>4s</th>
                  <th>6s</th>
                </tr>
              </thead>
              <tbody>
                {[...batters.entries()].map(([name, st]) => (
                  <tr key={name}>
                    <td>
                      {name} {st.out ? <span className="out-note">({st.out})</span> : <span className="not-out">*</span>}
                    </td>
                    <td>{st.runs}</td>
                    <td>{st.balls}</td>
                    <td>{st.fours}</td>
                    <td>{st.sixes}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="table-wrap" style={{ marginTop: '1rem' }}>
            <table className="sc-table">
              <thead>
                <tr>
                  <th>Bowler</th>
                  <th>O</th>
                  <th>R</th>
                  <th>W</th>
                </tr>
              </thead>
              <tbody>
                {[...bowlers.entries()].map(([name, st]) => (
                  <tr key={name}>
                    <td>{name}</td>
                    <td>
                      {Math.floor(st.legalBalls / 6)}.{st.legalBalls % 6}
                    </td>
                    <td>{st.runs}</td>
                    <td>{st.wickets}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
