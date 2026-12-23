import type { ChatMessage, LeaderboardEntry } from '@krikbuzz/shared';
import type { InningsSummaryItem } from '../components/AskTab.js';
import type { FeedBall, MatchViewInfo } from './streamReducer.js';

export interface OfflineMatchSnapshot {
  matchId: string;
  match: MatchViewInfo;
  balls: FeedBall[];
  lastAppliedSeq: number;
  leaderboard?: LeaderboardEntry[];
  chatMessages?: ChatMessage[];
  summaries?: InningsSummaryItem[];
  savedAt: string;
}

const DB_NAME = 'krikbuzz_offline_db';
const STORE_NAME = 'snapshots';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'matchId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB open failed'));
  });
}

export async function saveOfflineSnapshot(snapshot: OfflineMatchSnapshot): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(snapshot);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('IndexedDB write failed'));
    });
    db.close();
  } catch {
    // Graceful no-op in unsupported/private environments
  }
}

export async function loadOfflineSnapshot(
  matchId: string
): Promise<OfflineMatchSnapshot | null> {
  try {
    const db = await openDb();
    const record = await new Promise<OfflineMatchSnapshot | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(matchId);
      req.onsuccess = () => resolve((req.result as OfflineMatchSnapshot | undefined) ?? null);
      req.onerror = () => reject(req.error ?? new Error('IndexedDB read failed'));
    });
    db.close();
    return record;
  } catch {
    return null;
  }
}
