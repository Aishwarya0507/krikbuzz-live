# Krikbuzz Live — Public 50-Client WebSocket Load & Reconnect Report

- **Timestamp:** 2026-12-25T14:34:23.102Z
- **Target URL:** `wss://krikbuzz-web-jdrj.onrender.com/ws` (Render Free Web Service + Neon PostgreSQL + Redis Cloud)
- **Clients:** 50 concurrent native `ws` clients (`45` steady + `5` disconnect/reconnect)
- **Sequence Window:** `seq 46` -> `seq 54` (`380` total ball deliveries observed)
- **Raw Data:** [`docs/latency_raw.json`](latency_raw.json)

## Delivery & Ordering Results

| Metric | Measured Value |
|---|---:|
| Total Ball Observations | 380 |
| Steady Clients Missing > 1 Ball | 0 |
| Ordering Errors | 0 |
| Duplicate Ball Applications | 0 |
| Socket Errors | 0 |
| Reconnect Clients Tested | 5 / 5 passed (`since=50` -> recovered `[51, 52, 53]`, strictly contiguous) |

## Latency Measurements (Commit Timestamp to Client Receipt)

| Percentile | Latency (ms) |
|---|---:|
| Min | 2028 |
| p50 | 2280 |
| p95 | 4416 |
| Max | 4872 |

> **Measurement Note:** Latency is computed as `client_receipt_epoch_ms - server_ball_createdAt_ms`. This includes local Windows-to-Render NTP clock offset (observed baseline `~2.0s`), Neon PostgreSQL commit time, `OutboxDispatcher` polling (`50ms`), Redis Cloud publish hop, and public internet TLS/WSS transit.
