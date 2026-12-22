# Krikbuzz Live — Exact API & WebSocket Contracts

All schemas are defined and validated in [`packages/shared/src/contracts.ts`](../packages/shared/src/contracts.ts).

## Required Endpoints

| Method & Path | Request Body / Query | Required Response / Behavior | Auth / Role |
|---|---|---|---|
| `GET /api/health` | None | `200 { "status": "ok" }` | Public |
| `POST /api/auth/signup` | `{ email, password, name }` | `201 { token, user }` (role always `fan`) | Public |
| `POST /api/auth/login` | `{ email, password }` | `200 { token, user }` | Public |
| `GET /api/matches` | None | `200 { matches: [...] }` (includes `demo`) | Public |
| `GET /api/matches/:id/balls?since=<seq>` | Query `since` (integer >= 0) | `200 { balls: [...] }` ascending by `seq` | Public |
| `WS /ws?matchId=<id>&since=<seq>` | Query `matchId`, `since` | Native JSON WebSocket; `ball` events have increasing `seq` | Public |
| `POST /api/matches/:id/predictions` | `{ innings, over, bucket, roundId? }` | `bucket` in `0-5`, `6-10`, `11+`; locks on over's 1st ball | Fan / Admin |
| `GET /api/matches/:id/leaderboard` | None | `200 { matchId, roundId, leaderboard: [...] }` | Public |
| `POST /api/matches/:id/chat` | `{ text }` | 5 msgs/10s/user/match (`429`); AI abuse -> `422` | Fan / Admin |
| `POST /api/matches/:id/ask` | `{ question }` | `200 { answer, asOfSeq?, grounded?, evidence? }` | Configurable |
| `POST /api/matches/:id/simulate` | `SimulateDeliveryRequest` | Same transactional scoring pipeline as worker | Admin only (`403` for fan) |

## Requirements-to-Test Checklist

- [ ] **M1 Auth & Roles:** Signup/login, Bearer token, fan cannot call `/simulate` (Module 02).
- [ ] **M2 Live Feed & Scoring:** Legal balls, extras, strike, wickets, replay equivalence, restart persistence (Module 03).
- [ ] **M3 Realtime & Reconnect:** Standard `ws`, ordered missed-ball replay before live, 50-client < 1s (Modules 04, 10, 16).
- [ ] **M4 Predictions & Leaderboard:** One per fan/over/round, lock on 1st ball (incl. wide/no-ball), once-only settlement (Module 06).
- [ ] **M5 Moderated Chat:** 5/10s atomic limit (`429`), AI abuse rejection (`422`), plain-text rendering (Module 09).
- [ ] **M6 Grounded AI:** Non-blocking commentary from stored facts/conditions, `Ask` evidence + refusals (Modules 07, 08).
- [ ] **M7 Engineering & UX:** Responsive UI, accessibility, loading/empty/error states, CI, docs (Modules 01, 05, 11, 16).
