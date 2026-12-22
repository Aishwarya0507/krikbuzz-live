# Krikbuzz Live

**Every ball live. Every AI answer backed by match data.**

A mobile-first simulated cricket match centre built with TypeScript, React, Express, native WebSockets (`ws`), PostgreSQL, Redis, and Gemini AI.

## Workspace Layout

- `packages/shared`: Zod contracts, shared types, and (in Module 03) deterministic cricket scoring engine.
- `apps/api`: Express REST API, WebSocket hub, simulator, and AI worker.
- `apps/web`: React + TypeScript + Vite mobile-first PWA.
- `docs/`: [Contracts & Checklist](docs/CONTRACTS.md) and [Assumptions](docs/ASSUMPTIONS.md).

## Local Setup

1. Copy `.env.example` to `.env` and review values.
2. Install dependencies:
   ```bash
   npm install
   ```
3. Start PostgreSQL & Redis (when Docker is available):
   ```bash
   docker compose up -d
   ```
4. Run verification checks:
   ```bash
   npm run typecheck
   npm run lint
   npm run test
   npm run build
   ```
5. Start API & Web dev servers:
   ```bash
   npm run dev:api
   npm run dev:web
   ```
