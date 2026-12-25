import { writeFileSync } from 'node:fs';

const BASE_URL = process.env.LOAD_TEST_BASE_URL ?? 'https://krikbuzz-web-jdrj.onrender.com';

async function req(path, options = {}) {
  const res = await fetch(`${BASE_URL}${path}`, options);
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    // non-json
  }
  return { status: res.status, json, text };
}

async function main() {
  const results = [];
  const check = (name, pass, detail) => {
    results.push({ name, pass, detail });
    console.log(`[live-verify] ${pass ? 'PASS' : 'FAIL'} | ${name} | ${JSON.stringify(detail)}`);
  };

  const health = await req('/api/health');
  check('GET /api/health', health.status === 200 && health.json?.status === 'ok', health.json);

  const ready = await req('/api/ready');
  check('GET /api/ready', ready.status === 200 && ready.json?.status === 'ready', ready.json);

  const matches = await req('/api/matches');
  const demo = matches.json?.matches?.find((m) => m.id === 'demo');
  check('GET /api/matches includes demo', matches.status === 200 && Boolean(demo), {
    lastSeq: demo?.lastSeq,
    score: demo?.score
  });

  const balls = await req(`/api/matches/demo/balls?since=${Math.max(0, (demo?.lastSeq ?? 5) - 5)}`);
  const seqs = (balls.json?.balls ?? []).map((b) => b.seq);
  const ascending = seqs.every((s, i) => i === 0 || s > seqs[i - 1]);
  check('GET /api/matches/demo/balls?since=', balls.status === 200 && ascending, { count: seqs.length, seqs });

  // Auth: signup fan, verify fan cannot /simulate (403)
  const email = `judge_verify_${Date.now()}@example.com`;
  const signup = await req('/api/auth/signup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: 'JudgePassword123!', name: 'Judge Verify' })
  });
  check('POST /api/auth/signup (fan)', signup.status === 201 && signup.json?.user?.role === 'fan', {
    status: signup.status,
    role: signup.json?.user?.role
  });
  const token = signup.json?.token;

  const simDenied = await req('/api/matches/demo/simulate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ batterRuns: 4 })
  });
  check('Fan denied /simulate (403)', simDenied.status === 403, { status: simDenied.status });

  // Prediction + duplicate 409
  const matchSnap = await req('/api/matches/demo');
  const curInnings = matchSnap.json?.match?.currentInnings ?? 1;
  const curLegal = matchSnap.json?.match?.score?.legalBalls ?? 0;
  const futureOver = Math.min(20, Math.floor(curLegal / 6) + 2);
  const p1 = await req('/api/matches/demo/predictions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ innings: curInnings, over: futureOver, bucket: '6-10' })
  });
  const p2 = await req('/api/matches/demo/predictions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ innings: curInnings, over: futureOver, bucket: '0-5' })
  });
  check('Prediction create + duplicate 409', p1.status === 201 && p2.status === 409, {
    first: p1.status,
    duplicate: p2.status
  });

  // Live AI Ask checks
  const askKnown = await req('/api/matches/demo/ask', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ question: 'Who is the top scorer?' })
  });
  check('Ask known fact with evidence', askKnown.status === 200 && Boolean(askKnown.json?.evidence?.length), askKnown.json);

  const askCareer = await req('/api/matches/demo/ask', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ question: 'What is his career average in ODIs?' })
  });
  check('Ask unsupported career refusal', askCareer.status === 200 && askCareer.json?.answer?.toLowerCase().includes('unavailable'), askCareer.json);

  const askWinner = await req('/api/matches/demo/ask', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ question: 'Who will definitely win?' })
  });
  check('Ask unsupported winner certainty refusal', askWinner.status === 200 && askWinner.json?.answer?.toLowerCase().includes('cannot predict'), askWinner.json);

  // Live Chat + Gemini moderation 422 + rate limit 429
  const chatClean = await req('/api/matches/demo/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ text: 'What a cracking boundary!' })
  });
  check('Chat clean cricket slang (201)', chatClean.status === 201, { status: chatClean.status });

  const chatAbuse = await req('/api/matches/demo/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ text: 'You are a stupid idiot!' })
  });
  check('Chat abuse rejected (422)', chatAbuse.status === 422, { status: chatAbuse.status, error: chatAbuse.json?.error });

  // Remaining 4 calls to hit 5/10s limit -> 6th returns 429
  const statuses = [];
  for (let i = 0; i < 4; i++) {
    const r = await req('/api/matches/demo/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ text: `Go team ${i}` })
    });
    statuses.push(r.status);
  }
  check('Chat 5/10s rolling rate limit (429)', statuses.includes(429), { statuses });

  const pushKey = await req('/api/push/public-key');
  check('GET /api/push/public-key', pushKey.status === 200 && pushKey.json?.enabled === true, pushKey.json);

  const report = {
    timestamp: new Date().toISOString(),
    targetUrl: BASE_URL,
    passed: results.filter((r) => r.pass).length,
    total: results.length,
    results
  };
  writeFileSync('docs/live_verify_raw.json', JSON.stringify(report, null, 2));
}

main().catch((err) => {
  console.error('[live-verify] failed:', err);
  process.exit(1);
});
