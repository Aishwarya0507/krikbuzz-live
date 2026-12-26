# Krikbuzz Live — Architecture

## 1. System Architecture Diagram

```mermaid
flowchart LR
  subgraph Client["React 19 + Vite PWA (apps/web)"]
    UI["Multi-Page UI (/ , /commentary, /scorecard, /predict, /chat, /ask)"]
    Stream["useMatchStream + streamReducer"]
    IDB["IndexedDB Offline Cache + Service Worker"]
    UI --> Stream
    Stream --> IDB
  end

  subgraph Server["Node.js + Express + ws (apps/api)"]
    REST["REST API (/api/auth, /matches, /predictions, /chat, /ask, /push)"]
    WS["WsHub (/ws)"]
    Sim["SimulatorRunner (2s tick + lease fencing)"]
    Outbox["OutboxDispatcher"]
    AI["AiCommentaryWorker / InningsHighlightsWorker / AskService / Moderation"]
    Push["WicketPushWorker (VAPID)"]
  end

  subgraph Data["Shared State & External Services"]
    PG[("PostgreSQL (Neon / PGlite)")]
    Redis[("Redis (Pub/Sub + Sliding-Window Rate Limiter)")]
    Gemini["Google Gemini API"]
  end

  UI -->|HTTPS / JSON| REST
  Stream <-->|WebSocket /ws?since=| WS
  REST --> PG
  REST --> Redis
  Sim -->|Atomic TX + outbox_jobs| PG
  Outbox -->|Poll & Mark Done| PG
  Outbox -->|Publish| Redis
  Redis -->|Fan-out| WS
  AI -->|Read/Write| PG
  AI -->|JSON Schema| Gemini
  Push -->|Read Subscriptions| PG
```

---

## 2. Data Model (PostgreSQL)

- **`matches`** — Active match metadata (`id`, `title`, `is_simulated`, `active_round_id`, `last_seq`, `state_version`).
- **`rounds`** — Per-round fixture (`id`, `match_id`, `round_number`, `team_a`, `team_b`, `venue`, `pitch_conditions`, `weather_conditions`, `time_context`, `status`).
- **`innings`** — Innings totals (`id`, `round_id`, `innings_number`, `batting_team`, `bowling_team`, `legal_balls`, `runs`, `wickets`, `target`, `status`).
- **`players`** — 22-player squad per round (`id`, `round_id`, `team`, `name`, `role`, `batting_order`, `career_sim_runs`, `career_sim_wickets`, `career_sim_matches`).
- **`balls`** — Immutable delivery log with strictly monotonic `seq` per match (`id`, `match_id`, `round_id`, `seq`, `innings`, `over`, `ball_in_over`, `striker`, `non_striker`, `bowler`, `batter_runs`, `extras_type`, `extras_runs`, `dismissal_type`, `is_legal`, `score_after_json`).
- **`ball_commentary`** — Per-delivery commentary status (`ball_id`, `text`, `status`: `pending | ready | fallback`, `provider`, `model`).
- **`innings_summaries`** — 3-bullet evidence-backed AI highlights generated upon innings completion.
- **`users` & `refresh_tokens`** — Fan/admin accounts (`role`: `fan | admin`) and rotating refresh token hashes.
- **`predictions`** — Over run-range picks (`0-5`, `6-10`, `11+`) with status (`pending | settled | void`) and awarded `points` (`10` exact, `3` adjacent).
- **`chat_messages`** — AI-moderated fan chat (`moderation_status`: `accepted | rejected`, `moderation_reason`).
- **`outbox_jobs`** — Transactional outbox (`ball_broadcast`, `ai_commentary`, `commentary_broadcast`, `chat_broadcast`, `innings_highlights`, `wicket_push`) ensuring reliable ordered delivery.
- **`push_subscriptions`** — Browser VAPID push endpoints and keys for wicket alerts.
- **`worker_leases`** — Database lease fencing so only one `SimulatorRunner` ticks at a time across instances.

---

## 3. Core Flows & Reliability

1. **Lossless WebSocket Replay & Deduplication:**
   - Every delivery is persisted in `balls` with a monotonic `seq` before entering `outbox_jobs`.
   - Clients connect via `/ws?matchId=demo&since=<lastAppliedSeq>`. `WsHub` replays missed balls in order, switches to live pub/sub events, and `streamReducer` deduplicates overlaps by `seq`.
2. **Prediction Locking & Settlement:**
   - Predictions for over `N` lock atomically as soon as the first delivery of over `N` (including wides/no-balls) is recorded, preventing late or stale `roundId` submissions.
3. **Grounded AI & Fail-Safe Isolation:**
   - `AiCommentaryWorker` processes pending commentary jobs in parallel (`Promise.allSettled`) with a `2.5s` timeout and `30s` cooldown on `429` quota limits, falling back to deterministic summaries so live scoring never stalls.
   - `AskService` answers strictly from recorded match state, cites `asOfSeq` and evidence cards, and refuses unrecorded career stats or winner guarantees.

---

## 4. Key Trade-Offs

| Decision | Choice Made | Trade-Off & Rationale |
| :--- | :--- | :--- |
| **Live Scoring vs. AI Latency** | Transactional DB commit + async `outbox_jobs` for AI | Live ball updates arrive in milliseconds even if Gemini is slow or rate-limited; commentary updates asynchronously or falls back cleanly. |
| **Multi-Instance Fan-Out** | Redis Pub/Sub + PostgreSQL `outbox_jobs` | Avoids single-process memory lock-in; `OutboxDispatcher` + `?since=` HTTP replay recovers any missed pub/sub notifications. |
| **Chat Moderation Under Quota Limits** | Gemini moderation primary + `ALLOW_LOCAL_MODERATION_FALLBACK` option | Keeps chat usable with profanity screening if free-tier Gemini quota exhausts, while still supporting strict fail-closed `503` mode in tests. |
| **Offline Continuity** | IndexedDB snapshot/cursor + Service Worker | Fans can reload offline to view the last saved score and ask offline snapshot questions, while time-sensitive writes (predictions/chat) are disabled until reconnect. |
