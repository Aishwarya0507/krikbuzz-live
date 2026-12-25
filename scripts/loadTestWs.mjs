import { writeFileSync } from 'node:fs';
import { WebSocket } from 'ws';

const BASE_URL = process.env.LOAD_TEST_BASE_URL ?? 'https://krikbuzz-web-jdrj.onrender.com';
const WS_URL = BASE_URL.replace(/^http/, 'ws') + '/ws';
const CLIENT_COUNT = Number(process.env.LOAD_TEST_CLIENTS ?? 50);
const DURATION_MS = Number(process.env.LOAD_TEST_DURATION_MS ?? 35000);

async function main() {
  const matchRes = await fetch(`${BASE_URL}/api/matches/demo`);
  if (!matchRes.ok) throw new Error(`Failed to fetch /api/matches/demo: ${matchRes.status}`);
  const matchData = await matchRes.json();
  const startSeq = Number(matchData.match.lastSeq ?? 0);

  console.log(`[load-test] Starting ${CLIENT_COUNT} native WS clients against ${WS_URL} from seq=${startSeq} for ${DURATION_MS / 1000}s...`);

  const clients = [];
  const reconnectResults = [];

  for (let i = 0; i < CLIENT_COUNT; i++) {
    const ws = new WebSocket(`${WS_URL}?matchId=demo&since=${startSeq}`);
    const state = {
      id: i,
      ws,
      lastSeq: startSeq,
      receivedSeqs: [],
      latenciesMs: [],
      orderingErrors: 0,
      duplicates: 0,
      errors: 0
    };

    ws.on('message', (raw) => {
      const recvTime = Date.now();
      let msg;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return;
      }
      if (msg.type !== 'ball') return;

      if (msg.seq <= state.lastSeq) {
        if (state.receivedSeqs.includes(msg.seq)) {
          state.duplicates += 1;
        } else {
          state.orderingErrors += 1;
        }
        return;
      }
      if (msg.seq > state.lastSeq + 1 && state.receivedSeqs.length > 0) {
        state.orderingErrors += 1;
      }

      state.lastSeq = msg.seq;
      state.receivedSeqs.push(msg.seq);
      const serverTs = Date.parse(msg.createdAt);
      if (!Number.isNaN(serverTs)) {
        state.latenciesMs.push(recvTime - serverTs);
      }
    });

    ws.on('error', () => {
      state.errors += 1;
    });

    clients.push(state);
  }

  await Promise.all(
    clients.map(
      (c) =>
        new Promise((resolve) => {
          c.ws.once('open', resolve);
          setTimeout(resolve, 10000);
        })
    )
  );

  // Run live for half duration, then disconnect 5 clients for 8s and reconnect to verify replay
  await new Promise((r) => setTimeout(r, Math.floor(DURATION_MS / 2)));

  const reconnectSubset = clients.slice(0, 5);
  const disconnectSeqs = reconnectSubset.map((c) => c.lastSeq);
  for (const c of reconnectSubset) {
    c.ws.close();
  }

  await new Promise((r) => setTimeout(r, 8000));

  await Promise.all(
    reconnectSubset.map(
      (c, idx) =>
        new Promise((resolve) => {
          const since = disconnectSeqs[idx];
          const ws2 = new WebSocket(`${WS_URL}?matchId=demo&since=${since}`);
          const recovered = [];
          ws2.on('message', (raw) => {
            try {
              const msg = JSON.parse(raw.toString());
              if (msg.type === 'ball' && msg.seq > since) {
                recovered.push(msg.seq);
                if (msg.seq > c.lastSeq) {
                  c.lastSeq = msg.seq;
                  c.receivedSeqs.push(msg.seq);
                }
              }
            } catch {
              // ignore
            }
          });
          ws2.once('open', () => {
            setTimeout(() => {
              const ordered = recovered.every((s, i) => i === 0 || s === recovered[i - 1] + 1);
              reconnectResults.push({
                clientId: c.id,
                since,
                recoveredCount: recovered.length,
                recoveredSeqs: recovered,
                strictlyContiguous: ordered
              });
              ws2.close();
              resolve();
            }, 4000);
          });
        })
    )
  );

  await new Promise((r) => setTimeout(r, Math.max(2000, Math.floor(DURATION_MS / 2) - 12000)));

  for (const c of clients) {
    if (c.ws.readyState === WebSocket.OPEN) {
      c.ws.close();
    }
  }

  const allLatencies = clients.flatMap((c) => c.latenciesMs).sort((a, b) => a - b);
  const pct = (p) =>
    allLatencies.length === 0
      ? null
      : allLatencies[Math.min(allLatencies.length - 1, Math.floor((p / 100) * allLatencies.length))];

  const steadyClients = clients.slice(5);
  const maxDeliveredSeq = Math.max(...steadyClients.map((c) => c.lastSeq));
  const missedClients = steadyClients.filter((c) => c.lastSeq < maxDeliveredSeq - 1).length;
  const totalOrderingErrors = clients.reduce((s, c) => s + c.orderingErrors, 0);
  const totalDuplicates = clients.reduce((s, c) => s + c.duplicates, 0);
  const totalSocketErrors = clients.reduce((s, c) => s + c.errors, 0);

  const summary = {
    timestamp: new Date().toISOString(),
    targetUrl: WS_URL,
    clientCount: CLIENT_COUNT,
    startSeq,
    maxDeliveredSeq,
    totalBallObservations: allLatencies.length,
    steadyClientsWithLagGt1: missedClients,
    totalOrderingErrors,
    totalDuplicates,
    totalSocketErrors,
    latencyMs: {
      min: allLatencies[0] ?? null,
      p50: pct(50),
      p95: pct(95),
      max: allLatencies[allLatencies.length - 1] ?? null,
      note: 'Measured as client_receipt_epoch_ms - server_ball_createdAt_ms; includes any local-vs-Render NTP clock offset.'
    },
    reconnectResults
  };

  writeFileSync('docs/latency_raw.json', JSON.stringify(summary, null, 2));
  console.log('[load-test] Summary:', JSON.stringify(summary, null, 2));
}

main().catch((err) => {
  console.error('[load-test] failed:', err);
  process.exit(1);
});
