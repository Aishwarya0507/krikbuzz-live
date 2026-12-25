# Walkthrough & Judge Demo Notes

## 5-Minute Product Demonstration Script
1. **Immediate Public Demo:** Open `https://krikbuzz-web-jdrj.onrender.com` (no login required). Show the **Simulated demo** badge, live score/overs/CRR, current batters/bowler, last-6 chips, and 2-second ball updates.
2. **Lossless Reconnect Receipt:** Click **Test Disconnect**, wait 6–10 seconds, then click **Reconnect**. Point out the **Reconnect receipt** banner showing the exact recovered delivery count and sequence range.
3. **Predictions & Leaderboard:** Sign up as a fresh fan -> pick a bucket (`0-5`, `6-10`, `11+`) for the upcoming over -> show lock on first delivery and settlement at 6 legal balls.
4. **Grounded Ask AI:**
   - Ask *"Who is the top scorer?"* -> expand **Evidence** and point out **As of ball #N**.
   - Ask *"What is his career average?"* and *"Who will definitely win?"* -> show explicit refusal.
5. **Moderated Fan Chat:** Send a clean cricket message (`201`), send abuse (`422`), and hit the 5/10s limit (`429`).
6. **Bonuses & Reports:** Show Offline PWA cache/reload, Voice Ask mic/TTS controls, Wicket Alerts opt-in, and [`docs/LATENCY_REPORT.md`](LATENCY_REPORT.md).

## Key Architecture Answers
- **How replay & live cannot race:** `WsHub` registers the live Pub/Sub buffer *before* reading `H = matches.last_seq`, streams `since < seq <= H`, drains buffered events `> H` (filling any DB gaps), and switches to `live` on the same serialized per-socket queue.
- **How AI is constrained:** Scoring never waits for AI. Commentary receives only stored DB facts/conditions and passes a factuality regex/player check. `Ask` computes all stats in PostgreSQL at `asOfSeq` and refuses unstored history or winner predictions.
- **Real bugs diagnosed & fixed during build:**
  1. `UPDATE overs` SQL parameter mismatch (`42P18`) in `scoringPipeline.ts` caught by `simulator.test.ts`.
  2. `web-push` ESM default-import crash on Node 25 fixed via `createRequire` in `pushWorker.ts`.
  3. Unhandled `ioredis` `'error'` event crashing on transient DNS drops fixed with `.on('error', ...)` + `maxRetriesPerRequest: null`.
- **Scaling to 100,000 fans:** At 1 KB/ball every 2s, 100k fans = ~50 MB/s outbound payload. We keep one DB write and one shared AI commentary per ball, shard WebSocket gateways by match, bound outbound queues (`WS_MAX_BUFFERED_BYTES`), cache replay chunks, and use PostgreSQL + outbox as the durable recovery source (never Redis Pub/Sub alone).
