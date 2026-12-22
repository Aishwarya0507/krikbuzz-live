# Krikbuzz Live — Assumptions & Policy Register

This document records design conventions for details not explicitly specified in the contest screenshots.

| Topic | Adopted Default | Notes |
|---|---|---|
| Submission target | 26 Dec 2026, 11:59 PM IST | Earlier of the public rules (26 Dec) and dashboard (27 Dec) dates. |
| Prediction points | Exact = `10`, Adjacent = `3`, Other = `0` | Adjacent means `0-5` <-> `6-10` or `6-10` <-> `11+`. Configurable in domain config. |
| API over numbering | 1-based (`1..20`) | UI cricket notation (`floor(legalBalls/6).(legalBalls%6)`) remains separate. |
| Incomplete final over | Void pending predictions | Avoids leaving predictions stuck pending; explained visibly in UI. |
| Leaderboard scope | Current round | Deterministic tie-break: points DESC, exactPredictions DESC, userId ASC. |
| Prediction round scope | Targets active round by default | First-party UI also sends optional `roundId` to reject stale rollover submissions. |
| Demo format | 2 innings, max 20 overs/innings, 10 wickets | Continuous new rounds on `demo` without resetting `seq`. |
| Match context & AI grounding | Persisted fictional venue, pitch/weather, phase & player stats | AI commentary uses only stored facts and computed stats; never invents unstored history. |
| Language & branding | English UI/commentary; fictional teams/players | Moderation tests include English, Hindi/Hinglish, and harmless cricket slang. |
