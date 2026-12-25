# AI Usage Log — Krikbuzz Live

## 1. Where AI Tools Assisted Development
- **Scaffolding & Boilerplate:** Used AI assistance to structure the TypeScript monorepo (`@krikbuzz/shared`, `@krikbuzz/api`, `@krikbuzz/web`), Zod contract schemas, SQL migrations, and React components.
- **Verification & Bug Diagnosis:** Every generated module was verified with unit/integration tests (`Vitest` + `Supertest` + `PGlite` + `ws`) and live probes against `https://krikbuzz-web-jdrj.onrender.com`.

## 2. Strict Deterministic vs. AI Boundary in the Product
| Concern | Handled By | Why |
|---|---|---|
| Cricket scoring, overs (`4.3`), run rate, strike rotation, wickets | **Deterministic TypeScript** (`cricketEngine.ts`) | Zero tolerance for arithmetic or cricket-law hallucinations |
| Over prediction locking (`0-5`, `6-10`, `11+`) & `10/3/0` settlement | **PostgreSQL Transactions** (`predictionService.ts`) | Prevents race conditions and double point awards |
| Delivery ordering & reconnect replay | **PostgreSQL Ledger + `ws` Catch-up Queue** (`wsHub.ts`) | Guarantees zero missed/out-of-order balls |
| 5/10s Chat rate limiting | **Redis Lua Script** (`rateLimiter.ts`) | Atomic enforcement across replicas before AI is called |
| Ball-by-ball commentary | **Gemini (`gemini-3.5-flash-lite`)** (`commentaryWorker.ts`) | Non-blocking async job; grounded strictly in stored ball/condition/stat packet + factuality validator |
| Ask the Match (`POST /api/matches/:id/ask`) | **Intent Router + SQL Snapshot + Refusal** (`askService.ts`) | Parameterized SQL computes all numbers at `asOfSeq`; career/winner-certainty queries refused |
| Chat abuse moderation | **Gemini Structured Classifier** (`moderationService.ts`) | Classifies English/Hinglish/slang; returns `422` on abuse, fails closed (`503`) on outage |
| Innings highlights | **SQL Aggregates + Gemini Phrasing** (`highlightsWorker.ts`) | Selects 3 distinct evidence-backed highlights asynchronously |
