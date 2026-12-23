import { useCallback, useEffect, useRef, useState } from 'react';
import type { BallEvent, ChatMessage, LeaderboardEntry, WsServerMessage } from '@krikbuzz/shared';
import type { InningsSummaryItem } from '../components/AskTab.js';
import { loadOfflineSnapshot, saveOfflineSnapshot } from '../lib/offlineStore.js';
import {
  applyBallToStream,
  applyCommentaryToStream,
  type FeedBall,
  type MatchViewInfo,
  type StreamState
} from '../lib/streamReducer.js';

export type ConnectionStatus = 'loading' | 'live' | 'catching_up' | 'reconnecting' | 'paused_offline' | 'error';

function buildWsUrl(matchId: string, since: number): string {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const wsPath = import.meta.env.VITE_WS_PATH ?? '/ws';
  return `${proto}//${window.location.host}${wsPath}?matchId=${encodeURIComponent(matchId)}&since=${since}`;
}

export function useMatchStream(matchId = 'demo') {
  const [state, setState] = useState<StreamState>({
    match: null,
    balls: [],
    lastAppliedSeq: 0,
    reconnectReceipt: null
  });
  const [status, setStatus] = useState<ConnectionStatus>('loading');
  const [error, setError] = useState<string | null>(null);
  const [manualOffline, setManualOffline] = useState(false);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [summaries, setSummaries] = useState<InningsSummaryItem[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [offlineSavedAt, setOfflineSavedAt] = useState<string | null>(null);
  const [browserOffline, setBrowserOffline] = useState(
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );

  const stateRef = useRef(state);
  stateRef.current = state;

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectAttemptRef = useRef(0);
  const hasConnectedOnceRef = useRef(false);
  const isCatchingUpRef = useRef(false);
  const manualOfflineRef = useRef(false);
  manualOfflineRef.current = manualOffline;

  const fillGapFromHttp = useCallback(
    async (sinceSeq: number) => {
      const res = await fetch(`/api/matches/${encodeURIComponent(matchId)}/balls?since=${sinceSeq}`);
      if (!res.ok) throw new Error(`Replay failed (${res.status})`);
      const data = (await res.json()) as { balls: BallEvent[] };
      setState((prev) => {
        let next = prev;
        for (const ball of data.balls) {
          const applied = applyBallToStream(next, ball, { isCatchUp: true });
          if (applied.kind === 'applied') next = applied.state;
        }
        return next;
      });
    },
    [matchId]
  );

  const connectSocket = useCallback(() => {
    if (manualOfflineRef.current) return;

    const since = stateRef.current.lastAppliedSeq;
    const isReconnect = hasConnectedOnceRef.current || since > 0;
    if (isReconnect) {
      isCatchingUpRef.current = true;
      setStatus('catching_up');
    }

    const ws = new WebSocket(buildWsUrl(matchId, since));
    wsRef.current = ws;

    ws.onopen = () => {
      hasConnectedOnceRef.current = true;
      reconnectAttemptRef.current = 0;
      setError(null);
      setOfflineSavedAt(null);
      setStatus('live');
      // After initial catch-up burst settles, future balls are live
      setTimeout(() => {
        isCatchingUpRef.current = false;
      }, 400);
    };

    ws.onmessage = (evt) => {
      let msg: WsServerMessage;
      try {
        msg = JSON.parse(String(evt.data)) as WsServerMessage;
      } catch {
        return;
      }

      if (msg.type === 'ball') {
        const res = applyBallToStream(stateRef.current, msg, {
          isCatchUp: isCatchingUpRef.current
        });
        if (res.kind === 'applied') {
          setState(res.state);
        } else if (res.kind === 'gap') {
          void fillGapFromHttp(stateRef.current.lastAppliedSeq);
        }
      } else if (msg.type === 'commentary') {
        setState((prev) =>
          applyCommentaryToStream(prev, msg.ballSeq, msg.text, msg.status)
        );
      } else if (msg.type === 'leaderboard') {
        setLeaderboard(msg.leaderboard);
      } else if (msg.type === 'chat') {
        setChatMessages((prev) => {
          if (prev.some((m) => m.id === msg.message.id)) return prev;
          return [...prev, msg.message].slice(-100);
        });
      } else if (msg.type === 'innings_summary') {
        setSummaries((prev) => {
          const filtered = prev.filter(
            (s) => !(s.roundId === msg.roundId && s.innings === msg.innings)
          );
          return [{ roundId: msg.roundId, innings: msg.innings, highlights: msg.highlights }, ...filtered].slice(0, 2);
        });
      }
    };

    ws.onclose = () => {
      wsRef.current = null;
      if (manualOfflineRef.current) {
        setStatus('paused_offline');
        return;
      }
      setStatus('reconnecting');
      const attempt = reconnectAttemptRef.current;
      reconnectAttemptRef.current = Math.min(attempt + 1, 5);
      const baseDelay = Math.min(1000 * 2 ** attempt, 8000);
      const jitter = Math.floor(Math.random() * 400);
      setTimeout(() => {
        if (!manualOfflineRef.current) {
          connectSocket();
        }
      }, baseDelay + jitter);
    };

    ws.onerror = () => {
      setError('Realtime connection interrupted. Retrying...');
    };
  }, [fillGapFromHttp, matchId]);

  useEffect(() => {
    let cancelled = false;

    async function init() {
      try {
        setStatus('loading');
        setError(null);
        const res = await fetch(`/api/matches/${encodeURIComponent(matchId)}`);
        if (!res.ok) {
          throw new Error(`Failed to load match (${res.status})`);
        }
        const data = (await res.json()) as {
          match: MatchViewInfo;
          recentBalls: FeedBall[];
        };
        if (cancelled) return;

        const latestBall = data.recentBalls[data.recentBalls.length - 1];
        setState({
          match: data.match,
          balls: data.recentBalls,
          lastAppliedSeq: latestBall?.seq ?? data.match.lastSeq,
          reconnectReceipt: null
        });
        connectSocket();
      } catch (err) {
        if (cancelled) return;
        const cached = await loadOfflineSnapshot(matchId);
        if (cached) {
          setState({
            match: cached.match,
            balls: cached.balls,
            lastAppliedSeq: cached.lastAppliedSeq,
            reconnectReceipt: null
          });
          if (cached.leaderboard) setLeaderboard(cached.leaderboard);
          if (cached.chatMessages) setChatMessages(cached.chatMessages);
          if (cached.summaries) setSummaries(cached.summaries);
          setOfflineSavedAt(cached.savedAt);
          setStatus('paused_offline');
          setError(null);
        } else {
          setStatus('error');
          setError(err instanceof Error ? err.message : 'Unable to load match');
        }
      }
    }

    void init();

    const onOnline = () => {
      setBrowserOffline(false);
      if (!manualOfflineRef.current) {
        connectSocket();
      }
    };
    const onOffline = () => {
      setBrowserOffline(true);
      wsRef.current?.close();
      setStatus('paused_offline');
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    return () => {
      cancelled = true;
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      wsRef.current?.close();
    };
  }, [connectSocket, matchId]);

  useEffect(() => {
    if (!state.match) return;
    void saveOfflineSnapshot({
      matchId,
      match: state.match,
      balls: state.balls.slice(-60),
      lastAppliedSeq: state.lastAppliedSeq,
      leaderboard,
      chatMessages: chatMessages.slice(-50),
      summaries,
      savedAt: new Date().toISOString()
    });
  }, [chatMessages, leaderboard, matchId, state.balls, state.lastAppliedSeq, state.match, summaries]);

  const toggleSimulatedOffline = useCallback(() => {
    setManualOffline((prev) => {
      const next = !prev;
      if (next) {
        wsRef.current?.close();
        setStatus('paused_offline');
      } else {
        setTimeout(() => connectSocket(), 50);
      }
      return next;
    });
  }, [connectSocket]);

  const dismissReceipt = useCallback(() => {
    setState((prev) => ({ ...prev, reconnectReceipt: null }));
  }, []);

  return {
    match: state.match,
    balls: state.balls,
    lastAppliedSeq: state.lastAppliedSeq,
    reconnectReceipt: state.reconnectReceipt,
    status,
    error,
    manualOffline,
    leaderboard,
    setLeaderboard,
    summaries,
    setSummaries,
    chatMessages,
    setChatMessages,
    offlineSavedAt,
    isOffline: manualOffline || browserOffline || status === 'paused_offline',
    toggleSimulatedOffline,
    dismissReceipt
  };
}
