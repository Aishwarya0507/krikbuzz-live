import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { AskResponse } from '@krikbuzz/shared';
import { useVoiceAsk } from '../hooks/useVoiceAsk.js';
import { answerOfflineFromSnapshot } from '../lib/offlineAsk.js';
import type { FeedBall, MatchViewInfo } from '../lib/streamReducer.js';

export interface InningsSummaryItem {
  roundId: string;
  innings: number;
  highlights: string[];
}

interface AskTurn {
  id: string;
  question: string;
  response?: AskResponse;
  error?: string;
  loading: boolean;
  offlineUsed?: boolean;
}

interface AskTabProps {
  matchId: string;
  match?: MatchViewInfo;
  balls?: FeedBall[];
  lastAppliedSeq?: number;
  isOffline?: boolean;
  summaries: InningsSummaryItem[];
  draft: string;
  onDraftChange: (val: string) => void;
  onSummariesLoaded: (items: InningsSummaryItem[]) => void;
}

const SAMPLE_QUESTIONS = [
  'What is the current score?',
  'Who is the top scorer?',
  'Who is the leading wicket taker?',
  'What is the venue and pitch?',
  'What is his career average?',
  'Who will definitely win?'
];

export function AskTab({
  matchId,
  match,
  balls = [],
  lastAppliedSeq = 0,
  isOffline = false,
  summaries,
  draft,
  onDraftChange,
  onSummariesLoaded
}: AskTabProps) {
  const [turns, setTurns] = useState<AskTurn[]>([]);
  const [expandedEvidence, setExpandedEvidence] = useState<Record<string, boolean>>({});

  useEffect(() => {
    fetch(`/api/matches/${encodeURIComponent(matchId)}/highlights`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.summaries) {
          onSummariesLoaded(data.summaries as InningsSummaryItem[]);
        }
      })
      .catch(() => {
        // ignore initial fetch failure
      });
  }, [matchId, onSummariesLoaded]);

  const submitQuestion = useCallback(
    async (q: string) => {
      const trimmed = q.trim();
      if (!trimmed) return;

      const turnId = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      setTurns((prev) => [...prev, { id: turnId, question: trimmed, loading: true }]);
      onDraftChange('');

      if (isOffline && match) {
        const offlineRes = answerOfflineFromSnapshot(trimmed, match, balls, lastAppliedSeq);
        setTurns((prev) =>
          prev.map((t) =>
            t.id === turnId
              ? { ...t, loading: false, response: offlineRes, offlineUsed: true }
              : t
          )
        );
        return;
      }

      try {
        const res = await fetch(`/api/matches/${encodeURIComponent(matchId)}/ask`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ question: trimmed })
        });
        const data = await res.json();
        if (!res.ok) {
          setTurns((prev) =>
            prev.map((t) =>
              t.id === turnId
                ? { ...t, loading: false, error: data?.error?.message ?? 'Unable to answer question' }
                : t
            )
          );
        } else {
          setTurns((prev) =>
            prev.map((t) =>
              t.id === turnId ? { ...t, loading: false, response: data as AskResponse } : t
            )
          );
        }
      } catch {
        if (match) {
          const offlineRes = answerOfflineFromSnapshot(trimmed, match, balls, lastAppliedSeq);
          setTurns((prev) =>
            prev.map((t) =>
              t.id === turnId
                ? { ...t, loading: false, response: offlineRes, offlineUsed: true }
                : t
            )
          );
        } else {
          setTurns((prev) =>
            prev.map((t) =>
              t.id === turnId
                ? { ...t, loading: false, error: 'Network error reaching Ask service' }
                : t
            )
          );
        }
      }
    },
    [balls, isOffline, lastAppliedSeq, match, matchId, onDraftChange]
  );

  const voice = useVoiceAsk((spokenText) => {
    onDraftChange(spokenText);
    void submitQuestion(spokenText);
  });

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void submitQuestion(draft);
  };

  const toggleEvidence = (turnId: string) => {
    setExpandedEvidence((prev) => ({
      ...prev,
      [turnId]: !(prev[turnId] ?? true)
    }));
  };

  return (
    <div className="tab-panel stack-gap">
      <section className="panel-card ask-panel">
        <div className="card-head">
          <div>
            <h3>Ask the Match</h3>
            <p className="muted-inline" style={{ fontSize: '0.8rem', margin: '0.15rem 0 0' }}>
              Grounded in recorded PostgreSQL match data · Refuses unstored history
            </p>
          </div>
          {turns.length > 0 && (
            <button
              type="button"
              className="btn-ghost"
              onClick={() => setTurns([])}
            >
              Clear
            </button>
          )}
        </div>

        <div className="ask-thread" aria-label="Ask AI conversation">
          {turns.length === 0 ? (
            <div className="ask-empty">
              <p className="ask-empty-title">Ask anything about this live match</p>
              <p className="muted-inline" style={{ fontSize: '0.84rem', margin: 0 }}>
                Tap a quick question below or type/speak your own. Every answer cites its exact ball snapshot.
              </p>
            </div>
          ) : (
            turns.map((turn) => {
              const showEv = expandedEvidence[turn.id] ?? true;
              return (
                <div key={turn.id} className="ask-turn">
                  <div className="ask-user-msg">
                    <span className="ask-msg-label">You</span>
                    <div className="ask-user-bubble">{turn.question}</div>
                  </div>

                  <div className="ask-ai-msg">
                    {turn.loading ? (
                      <div className="ask-ai-card loading">
                        <span className="snapshot-pill">Checking match ledger...</span>
                      </div>
                    ) : turn.error ? (
                      <div className="alert-error" role="alert">
                        {turn.error}
                      </div>
                    ) : turn.response ? (
                      <div className="ask-ai-card">
                        <div className="ask-answer-top">
                          <div className="ask-badges">
                            <span className="snapshot-pill">
                              As of ball #{turn.response.asOfSeq ?? 0}
                            </span>
                            {turn.offlineUsed && (
                              <span className="tag-fallback">Offline snapshot</span>
                            )}
                          </div>
                          <div className="ask-actions-row">
                            {voice.ttsSupported && (
                              <>
                                <button
                                  type="button"
                                  className="btn-ghost-sm"
                                  onClick={() =>
                                    voice.speaking
                                      ? voice.stopSpeaking()
                                      : voice.speakAnswer(turn.response!.answer)
                                  }
                                  disabled={voice.muted && !voice.speaking}
                                >
                                  {voice.speaking ? 'Stop' : 'Read aloud'}
                                </button>
                                <button
                                  type="button"
                                  className="btn-ghost-sm"
                                  onClick={() => {
                                    if (!voice.muted && voice.speaking) voice.stopSpeaking();
                                    voice.setMuted((m) => !m);
                                  }}
                                >
                                  {voice.muted ? 'Unmute' : 'Mute'}
                                </button>
                              </>
                            )}
                            {turn.response.evidence && turn.response.evidence.length > 0 && (
                              <button
                                type="button"
                                className="btn-ghost-sm"
                                onClick={() => toggleEvidence(turn.id)}
                              >
                                {showEv ? 'Hide evidence' : 'Evidence'}
                              </button>
                            )}
                          </div>
                        </div>

                        <p className="ask-answer-text">{turn.response.answer}</p>

                        {showEv && turn.response.evidence && turn.response.evidence.length > 0 && (
                          <div className="evidence-grid">
                            {turn.response.evidence.map((ev) => (
                              <div key={ev.factId} className="evidence-chip">
                                <span className="evidence-label">{ev.label}</span>
                                <strong className="evidence-val">{ev.value}</strong>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    ) : null}
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="quick-chips" style={{ marginTop: '0.75rem' }}>
          {SAMPLE_QUESTIONS.map((q) => (
            <button
              key={q}
              type="button"
              className="chip-btn"
              onClick={() => void submitQuestion(q)}
            >
              {q}
            </button>
          ))}
        </div>

        <form onSubmit={handleSubmit} className="ask-form" style={{ marginTop: '0.75rem', marginBottom: 0 }}>
          <input
            type="text"
            value={draft}
            onChange={(e) => onDraftChange(e.target.value)}
            placeholder="Ask about score, top scorer, wickets, pitch..."
            maxLength={300}
            aria-label="Ask a question about the match"
          />
          {voice.supported && (
            <button
              type="button"
              className={`btn-outline ${voice.listening ? 'voice-active' : ''}`}
              onClick={voice.listening ? voice.stopListening : voice.startListening}
              aria-pressed={voice.listening}
              title="Ask using microphone"
            >
              {voice.listening ? 'Stop Mic' : 'Voice'}
            </button>
          )}
          <button type="submit" className="btn-primary" disabled={!draft.trim()}>
            Ask
          </button>
        </form>

        {!voice.supported && (
          <p className="muted-inline" style={{ fontSize: '0.76rem', margin: '0.4rem 0 0' }}>
            Voice input is unavailable in this browser; text Ask is ready.
          </p>
        )}

        {voice.listening && (
          <div className="voice-status" role="status" style={{ marginTop: '0.6rem', marginBottom: 0 }}>
            Listening... {voice.transcript ? `"${voice.transcript}"` : 'Speak your question'}
          </div>
        )}

        {voice.voiceError && (
          <div className="alert-error" role="alert" style={{ marginTop: '0.6rem' }}>
            {voice.voiceError}
          </div>
        )}
      </section>

      <section className="panel-card">
        <div className="card-head">
          <h3>Innings Highlights</h3>
          <span className="muted-inline" style={{ fontSize: '0.78rem' }}>
            3 evidence-backed takeaways
          </span>
        </div>
        {summaries.length === 0 ? (
          <div className="empty-card">
            Highlights generate automatically when an innings completes.
          </div>
        ) : (
          <div className="highlights-stack">
            {summaries.map((s) => (
              <div key={`${s.roundId}_${s.innings}`} className="highlight-box">
                <div className="over-tag">Innings {s.innings} Summary</div>
                <ul className="highlight-list">
                  {s.highlights.map((h, idx) => (
                    <li key={idx}>{h}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
