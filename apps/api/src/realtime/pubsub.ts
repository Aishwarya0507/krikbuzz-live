import { EventEmitter } from 'node:events';
import { Redis } from 'ioredis';

export type PubSubHandler = (channel: string, message: string) => void;

export interface PubSubBus {
  publish(channel: string, message: string): Promise<void>;
  subscribe(channel: string, handler: PubSubHandler): Promise<() => Promise<void>>;
  close(): Promise<void>;
}

export function createInMemoryPubSub(): PubSubBus {
  const emitter = new EventEmitter();
  emitter.setMaxListeners(1000);

  return {
    async publish(channel: string, message: string): Promise<void> {
      emitter.emit(channel, message);
    },
    async subscribe(channel: string, handler: PubSubHandler): Promise<() => Promise<void>> {
      const listener = (msg: string) => handler(channel, msg);
      emitter.on(channel, listener);
      return async () => {
        emitter.off(channel, listener);
      };
    },
    async close(): Promise<void> {
      emitter.removeAllListeners();
    }
  };
}

export function createRedisPubSub(redisUrl: string): PubSubBus {
  const prefix = process.env.REDIS_KEY_PREFIX ?? 'krikbuzz:';
  const pub = new Redis(redisUrl, { maxRetriesPerRequest: null });
  const sub = new Redis(redisUrl, { maxRetriesPerRequest: null });
  pub.on('error', (err) => console.error('[redis-pub] error:', err.message));
  sub.on('error', (err) => console.error('[redis-sub] error:', err.message));
  const handlers = new Map<string, Set<PubSubHandler>>();

  sub.on('message', (prefixedChannel: string, message: string) => {
    const channel = prefixedChannel.startsWith(prefix)
      ? prefixedChannel.slice(prefix.length)
      : prefixedChannel;
    const set = handlers.get(channel);
    if (!set) return;
    for (const fn of set) {
      fn(channel, message);
    }
  });

  return {
    async publish(channel: string, message: string): Promise<void> {
      await pub.publish(`${prefix}${channel}`, message);
    },
    async subscribe(channel: string, handler: PubSubHandler): Promise<() => Promise<void>> {
      let set = handlers.get(channel);
      const isNew = !set;
      if (!set) {
        set = new Set();
        handlers.set(channel, set);
      }
      set.add(handler);
      if (isNew) {
        await sub.subscribe(`${prefix}${channel}`);
      }

      return async () => {
        const current = handlers.get(channel);
        if (!current) return;
        current.delete(handler);
        if (current.size === 0) {
          handlers.delete(channel);
          await sub.unsubscribe(`${prefix}${channel}`);
        }
      };
    },
    async close(): Promise<void> {
      await Promise.allSettled([sub.quit(), pub.quit()]);
    }
  };
}
