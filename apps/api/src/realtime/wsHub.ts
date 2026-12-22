import type { Server as HttpServer } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import type { BallEvent, WsServerMessage } from '@krikbuzz/shared';
import type { DbPool } from '../db/types.js';
import { fetchBallsSince } from '../routes/matches.js';
import type { PubSubBus } from './pubsub.js';

interface ClientState {
  ws: WebSocket;
  matchId: string;
  mode: 'catching_up' | 'live';
  buffer: WsServerMessage[];
  lastSentBallSeq: number;
  isAlive: boolean;
  sendQueue: Promise<void>;
}

export class WsHub {
  private readonly wss: WebSocketServer;
  private readonly clients = new Set<ClientState>();
  private readonly unsubscribers = new Map<string, () => Promise<void>>();
  private readonly hubLastSeenSeq = new Map<string, number>();
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private reconcileTimer: NodeJS.Timeout | null = null;
  private readonly maxBufferedBytes: number;
  private readonly replayBatchSize: number;

  constructor(
    server: HttpServer,
    private readonly db: DbPool,
    private readonly pubsub: PubSubBus,
    options?: {
      heartbeatMs?: number;
      reconcileMs?: number;
      maxBufferedBytes?: number;
      replayBatchSize?: number;
    }
  ) {
    this.maxBufferedBytes =
      options?.maxBufferedBytes ?? Number(process.env.WS_MAX_BUFFERED_BYTES ?? 65536);
    this.replayBatchSize =
      options?.replayBatchSize ?? Number(process.env.REPLAY_BATCH_SIZE ?? 200);

    this.wss = new WebSocketServer({ server, path: '/ws' });
    this.wss.on('connection', (ws, req) => {
      void this.handleConnection(ws, req.url ?? '/ws');
    });

    const heartbeatMs = options?.heartbeatMs ?? Number(process.env.WS_HEARTBEAT_MS ?? 15000);
    if (heartbeatMs > 0) {
      this.heartbeatTimer = setInterval(() => {
        for (const client of this.clients) {
          if (!client.isAlive) {
            client.ws.terminate();
            this.clients.delete(client);
            continue;
          }
          client.isAlive = false;
          client.ws.ping();
        }
      }, heartbeatMs);
    }

    const reconcileMs = options?.reconcileMs ?? Number(process.env.HUB_RECONCILE_MS ?? 500);
    if (reconcileMs > 0) {
      this.reconcileTimer = setInterval(() => {
        void this.reconcileHighWater();
      }, reconcileMs);
    }
  }

  private async ensureMatchSubscribed(matchId: string): Promise<void> {
    if (this.unsubscribers.has(matchId)) return;

    const unsub = await this.pubsub.subscribe(`match:${matchId}`, (_channel, raw) => {
      let msg: WsServerMessage;
      try {
        msg = JSON.parse(raw) as WsServerMessage;
      } catch {
        return;
      }

      if (msg.type === 'ball') {
        const prev = this.hubLastSeenSeq.get(matchId) ?? 0;
        if (msg.seq > prev) {
          this.hubLastSeenSeq.set(matchId, msg.seq);
        }
      }

      for (const client of this.clients) {
        if (client.matchId !== matchId) continue;
        if (client.mode === 'catching_up') {
          client.buffer.push(msg);
        } else {
          this.enqueueClientWork(client, () => this.deliverLiveMessage(client, msg));
        }
      }
    });

    this.unsubscribers.set(matchId, unsub);
  }

  private enqueueClientWork(client: ClientState, work: () => Promise<void>): void {
    client.sendQueue = client.sendQueue
      .then(work)
      .catch((err) => {
        console.error('[ws-hub] client delivery error:', err);
      });
  }

  private sendRaw(client: ClientState, msg: WsServerMessage): void {
    if (client.ws.readyState !== WebSocket.OPEN) return;
    if (client.ws.bufferedAmount > this.maxBufferedBytes) {
      // Disconnect persistently slow consumer so it can reconnect and replay later
      client.ws.close(1013, 'Slow consumer');
      this.clients.delete(client);
      return;
    }
    client.ws.send(JSON.stringify(msg));
  }

  private async deliverLiveMessage(client: ClientState, msg: WsServerMessage): Promise<void> {
    if (msg.type !== 'ball') {
      this.sendRaw(client, msg);
      return;
    }

    // Deduplicate already-sent balls
    if (msg.seq <= client.lastSentBallSeq) {
      return;
    }

    // Gap detected: fetch missing balls from PostgreSQL before sending later ball
    if (msg.seq > client.lastSentBallSeq + 1) {
      const missing = await fetchBallsSince(
        this.db,
        client.matchId,
        client.lastSentBallSeq,
        msg.seq - 1
      );
      for (const b of missing) {
        if (b.seq > client.lastSentBallSeq) {
          this.sendRaw(client, b);
          client.lastSentBallSeq = b.seq;
        }
      }
    }

    if (msg.seq > client.lastSentBallSeq) {
      this.sendRaw(client, msg);
      client.lastSentBallSeq = msg.seq;
    }
  }

  private async handleConnection(ws: WebSocket, reqUrl: string): Promise<void> {
    const parsedUrl = new URL(reqUrl, 'http://localhost');
    const matchId = parsedUrl.searchParams.get('matchId')?.trim() ?? '';
    const rawSince = parsedUrl.searchParams.get('since') ?? '0';

    if (!matchId || !/^\d+$/.test(rawSince)) {
      ws.close(1008, 'Invalid matchId or since cursor');
      return;
    }

    const since = Number(rawSince);

    const matchRes = await this.db.query<{ last_seq: number }>(
      'SELECT last_seq FROM matches WHERE id = $1',
      [matchId]
    );
    if (!matchRes.rows[0]) {
      ws.close(1008, 'Unknown matchId');
      return;
    }

    const client: ClientState = {
      ws,
      matchId,
      mode: 'catching_up',
      buffer: [],
      lastSentBallSeq: since,
      isAlive: true,
      sendQueue: Promise.resolve()
    };

    this.clients.add(client);

    ws.on('pong', () => {
      client.isAlive = true;
    });

    ws.on('close', () => {
      this.clients.delete(client);
    });

    // 1. Register catch-up subscription BEFORE reading high-water mark H
    await this.ensureMatchSubscribed(matchId);

    // 2. Read committed high-water sequence H
    const hwRes = await this.db.query<{ last_seq: number }>(
      'SELECT last_seq FROM matches WHERE id = $1',
      [matchId]
    );
    const highWater = hwRes.rows[0]?.last_seq ?? 0;

    // 3. Stream stored deliveries where since < seq <= H, chunked internally without truncation
    this.enqueueClientWork(client, async () => {
      let cursor = since;
      while (cursor < highWater && ws.readyState === WebSocket.OPEN) {
        const chunkEnd = Math.min(cursor + this.replayBatchSize, highWater);
        const balls: BallEvent[] = await fetchBallsSince(this.db, matchId, cursor, chunkEnd);
        for (const ball of balls) {
          if (ball.seq > client.lastSentBallSeq) {
            this.sendRaw(client, ball);
            client.lastSentBallSeq = ball.seq;
          }
        }
        cursor = chunkEnd;
      }

      // 4. Drain buffered live notifications above H, filling any gaps from DB
      while (client.buffer.length > 0 && ws.readyState === WebSocket.OPEN) {
        const batch = client.buffer.splice(0, client.buffer.length);
        // Sort ball messages by seq while preserving non-ball order
        batch.sort((a, b) => {
          if (a.type === 'ball' && b.type === 'ball') return a.seq - b.seq;
          return 0;
        });

        for (const msg of batch) {
          await this.deliverLiveMessage(client, msg);
        }
      }

      // 5. Switch to live mode on the same serialized queue
      client.mode = 'live';
    });
  }

  async reconcileHighWater(): Promise<void> {
    if (this.clients.size === 0) return;

    const activeMatchIds = new Set<string>();
    for (const c of this.clients) {
      if (c.mode === 'live') activeMatchIds.add(c.matchId);
    }

    for (const matchId of activeMatchIds) {
      const res = await this.db.query<{ last_seq: number }>(
        'SELECT last_seq FROM matches WHERE id = $1',
        [matchId]
      );
      const dbLastSeq = res.rows[0]?.last_seq ?? 0;
      const hubSeen = this.hubLastSeenSeq.get(matchId) ?? 0;

      if (dbLastSeq > hubSeen) {
        const missed = await fetchBallsSince(this.db, matchId, hubSeen, dbLastSeq);
        for (const ball of missed) {
          this.hubLastSeenSeq.set(matchId, ball.seq);
          for (const client of this.clients) {
            if (client.matchId === matchId && client.mode === 'live') {
              this.enqueueClientWork(client, () => this.deliverLiveMessage(client, ball));
            }
          }
        }
      }
    }
  }

  getConnectedCount(): number {
    return this.clients.size;
  }

  async close(): Promise<void> {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.reconcileTimer) {
      clearInterval(this.reconcileTimer);
      this.reconcileTimer = null;
    }
    for (const unsub of this.unsubscribers.values()) {
      await unsub();
    }
    this.unsubscribers.clear();
    for (const client of this.clients) {
      client.ws.close(1001, 'Server shutting down');
    }
    this.clients.clear();
    await new Promise<void>((resolve) => {
      this.wss.close(() => resolve());
    });
  }
}
