# Krikbuzz Live

**Every ball live. Every AI answer backed by match data.**

- **Live Deployment:** https://krikbuzz-web-jdrj.onrender.com
- **Repository:** https://github.com/Aishwarya0507/krikbuzz-live

## 3-Line Summary
> Krikbuzz Live is a mobile-first cricket match centre with a continuous simulated match, live predictions and moderated fan chat.
> Persisted delivery sequences support ordered reconnect recovery; AI commentary and match answers use recorded events.
> The repository includes contract tests, a public 50-client delivery report, deployment instructions and the tested bonuses listed below.

## Judge Quick Start
1. Open **https://krikbuzz-web-jdrj.onrender.com** — the `demo` match streams immediately with no password required.
2. Click **Test Disconnect** -> wait 8s -> click **Reconnect** to verify the **Reconnect receipt**.
3. Click **Sign In -> Sign Up** to create a fan account and test **Predict & Ranks**, **Fan Chat** (`422` moderation / `429` 5-per-10s limit), and **Ask AI** (evidence + `asOfSeq` + refusals).

## Test Logins & Demo Access
- **Live Match Viewing (`/` , `/commentary`, `/scorecard`, `/ask`):** Public — no login required.
- **Fan Account (for Predictions & Fan Chat):** Click **Sign In -> Sign Up** on https://krikbuzz-web-jdrj.onrender.com (any email + password, role is always `fan`).
- **Admin Role (optional local/ops):** Bootstrapped via `BOOTSTRAP_ADMIN_EMAIL` / `BOOTSTRAP_ADMIN_PASSWORD` in `.env` (never committed).

## Feature Status
| Feature | Status | Notes |
| :--- | :--- | :--- |
| Live Ball Simulator & `/ws` Replay | Implemented | 2s tick, monotonic `seq`, `?since=` recovery |
| AI Commentary & Innings Highlights | Implemented | Grounded Gemini JSON + fast fallback on `429` |
| Over Predictions & Leaderboard | Implemented | Exact `10 pts`, adjacent `3 pts`, locks on 1st ball |
| Live Fan Chat | Implemented | 5 msgs / 10s rate limit + moderation (`422`) |
| Grounded Ask AI & Voice Ask | Implemented | Cites `asOfSeq` + evidence; refuses career/winner |
| Offline PWA & Wicket Push Alerts | Implemented | IndexedDB cache + VAPID Web Push |

## Documentation & Reports
- [Architecture & Data Model](ARCHITECTURE.md)
- [Environment Template](.env.example)
- [API Contracts & Checklist](docs/CONTRACTS.md)
- [Assumptions Register](docs/ASSUMPTIONS.md)
- [Operations & Deployment Runbook](docs/OPERATIONS.md)
- [50-Client WebSocket Latency Report](docs/LATENCY_REPORT.md) ([Raw Data](docs/latency_raw.json))
- [AI Usage Log](AI_USAGE.md)
- [Walkthrough & Demo Notes](docs/WALKTHROUGH_NOTES.md)

## Implemented Bonuses
- **Offline PWA:** Service worker shell cache + IndexedDB snapshot/cursor + offline Ask fallback + disabled time-sensitive writes.
- **Voice Ask:** Web Speech API microphone input + transcript + optional read-aloud with mute/stop + text fallback.
- **Wicket Push:** VAPID Web Push opt-in (`Wicket Alerts`), deduplicated worker notifications, and `410` subscription cleanup.

## Local Development & Tests
```bash
npm install
npm run build
npm run typecheck
npm run lint
npm run test
```
