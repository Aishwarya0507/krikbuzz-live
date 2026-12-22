import { useEffect, useState } from 'react';
import { HealthResponseSchema } from '@krikbuzz/shared';

type HealthState = 'checking' | 'ok' | 'unreachable';

export function App() {
  const [health, setHealth] = useState<HealthState>('checking');

  useEffect(() => {
    let active = true;
    fetch('/api/health')
      .then((res) => res.json())
      .then((data) => {
        if (!active) return;
        const parsed = HealthResponseSchema.safeParse(data);
        setHealth(parsed.success ? 'ok' : 'unreachable');
      })
      .catch(() => {
        if (active) setHealth('unreachable');
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <main className="shell">
      <header className="shell-header">
        <div className="brand">
          <span className="brand-dot" aria-hidden="true" />
          <h1>Krikbuzz Live</h1>
        </div>
        <span className="badge-demo">Simulated demo</span>
      </header>

      <section className="status-card" aria-live="polite">
        <h2>Module 01 — Foundation Shell</h2>
        <p>
          API Health:{' '}
          <strong className={`health-${health}`}>
            {health === 'checking'
              ? 'Checking /api/health...'
              : health === 'ok'
                ? 'ok'
                : 'unreachable (start API server)'}
          </strong>
        </p>
        <p className="muted">
          Every ball live. Every AI answer backed by match data.
        </p>
      </section>
    </main>
  );
}
