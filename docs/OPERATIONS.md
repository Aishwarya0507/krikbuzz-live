# Krikbuzz Live — Production Deployment & Operations Runbook

## 1. Architecture Overview (Single HTTPS Origin)

- **`krikbuzz-web` (2 replicas):** Serves compiled React PWA (`/`), REST API (`/api/*`), and native WebSockets (`/ws`).
- **`krikbuzz-simulator` (1 worker):** Exclusive lease-fenced 2-second delivery generator.
- **`krikbuzz-worker` (1 worker):** Outbox dispatcher, Gemini AI commentary & highlights workers, and VAPID wicket push worker.
- **`krikbuzz-db` (PostgreSQL 16):** Durable ledger, snapshots, predictions, chat, and outbox.
- **Redis Cloud:** Cross-instance Pub/Sub and atomic 5/10s rolling rate limiter.

## 2. Deploying via Render Blueprint

1. Push `main` to `https://github.com/Aishwarya0507/krikbuzz-live`.
2. In Render Dashboard -> **New** -> **Blueprint** -> select `Aishwarya0507/krikbuzz-live`.
3. Render reads [`render.yaml`](../render.yaml) and prompts for the `sync: false` secrets:
   - `REDIS_URL`: Your Redis Cloud connection URI (`redis://default:<password>@<host>:<port>`).
   - `GEMINI_API_KEY`: Your Google AI Studio API key (`AIza...`).
   - `APP_ORIGIN` & `ALLOWED_ORIGINS`: Your Render HTTPS URL (e.g., `https://krikbuzz-web.onrender.com`).
   - `VAPID_PUBLIC_KEY` & `VAPID_PRIVATE_KEY`: Generated via `npm run push:vapid --workspace=@krikbuzz/api`.
   - `VAPID_SUBJECT`: `mailto:<your-ops-email>`.
   - `BOOTSTRAP_ADMIN_EMAIL` & `BOOTSTRAP_ADMIN_PASSWORD`: Private admin credentials (remove `BOOTSTRAP_ADMIN_PASSWORD` from env after initial bootstrap if desired).
4. Render runs `preDeployCommand` (`npm run db:migrate --workspace=@krikbuzz/api`) **once** per deploy before starting the 2 web replicas.

## 3. Health, Readiness & Monitoring

- **Liveness:** `GET /api/health` -> `200 { "status": "ok" }`
- **Readiness:** `GET /api/ready` -> `200 { "status": "ready", "db": "ok" }` (or `503` if DB unreachable)
- **Key Metrics to Watch:** Simulator tick cadence (`~2s`), `outbox_jobs` pending count/age, and Gemini API RPM/error logs.

## 4. Backup, Restore Drill & Rollback

- **Backup:** Render `basic-256mb` PostgreSQL includes automated daily backups.
- **Restore Drill:** Restore a snapshot into a *separate* staging database on Render and verify `SELECT MAX(seq) FROM balls;` and `SELECT COUNT(*) FROM point_awards;`—never overwrite production during a drill.
- **Rollback:** In Render Dashboard -> `krikbuzz-web` / `krikbuzz-worker` / `krikbuzz-simulator` -> **Events** -> **Rollback to previous deploy**.
