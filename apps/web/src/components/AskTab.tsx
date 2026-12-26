import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useAutoAnimate } from '@formkit/auto-animate/react';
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
  role: 'user' | 'assistant';
  text: string;
  response?: AskResponse;
  isError?: boolean;
  timestamp: string;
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
  const [loading, setLoading] = useState(false);
  const [turns, setTurns] = useState<AskTurn[]>([]);
  const [expandedEvidence, setExpandedEvidence] = useState<Record<string, boolean>>({});
  const [threadRef] = useAutoAnimate<HTMLDivElement>({ duration: 220 });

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
      if (!trimmed || loading) return;

      const userTurn: AskTurn = {
        id: `u_${Date.now()}`,
        role: 'user',
        text: trimmed,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      };

      setTurns((prev) => [...prev, userTurn]);
      onDraftChange('');
      setLoading(true);

      if (isOffline && match) {
        const offlineRes = answerOfflineFromSnapshot(trimmed, match, balls, lastAppliedSeq);
        const aiId = `a_${Date.now()}`;
        setTurns((prev) => [
          ...prev,
          {
            id: aiId,
            role: 'assistant',
            text: offlineRes.answer,
            response: offlineRes,
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
          }
        ]);
        setExpandedEvidence((prev) => ({ ...prev, [aiId]: true }));
        setLoading(false);
        return;
      }

      try {
        const res = await fetch(`/api/matches/${encodeURIComponent(matchId)}/ask`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ question: trimmed })
        });
        const data = await res.json();
        const aiId = `a_${Date.now()}`;
        if (!res.ok) {
          setTurns((prev) => [
            ...prev,
            {
              id: aiId,
              role: 'assistant',
              text: data?.error?.message ?? 'Unable to answer question',
              isError: true,
              timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
            }
          ]);
        } else {
          const parsed = data as AskResponse;
          setTurns((prev) => [
            ...prev,
            {
              id: aiId,
              role: 'assistant',
              text: parsed.answer,
              response: parsed,
              timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
            }
          ]);
          setExpandedEvidence((prev) => ({ ...prev, [aiId]: true }));
        }
      } catch {
        if (match) {
          const offlineRes = answerOfflineFromSnapshot(trimmed, match, balls, lastAppliedSeq);
          const aiId = `a_${Date.now()}`;
          setTurns((prev) => [
            ...prev,
            {
              id: aiId,
              role: 'assistant',
              text: offlineRes.answer,
              response: offlineRes,
              timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
            }
          ]);
          setExpandedEvidence((prev) => ({ ...prev, [aiId]: true }));
        } else {
          setTurns((prev) => [
            ...prev,
            {
              id: `e_${Date.now()}`,
              role: 'assistant',
              text: 'Network error reaching Ask service. Please try again.',
              isError: true,
              timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
            }
          ]);
        }
      } finally {
        setLoading(false);
      }
    },
    [balls, isOffline, lastAppliedSeq, loading, match, matchId, onDraftChange]
  );

  const voice = useVoiceAsk((spokenText) => {
    onDraftChange(spokenText);
    void submitQuestion(spokenText);
  });

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void submitQuestion(draft);
  };

  return (
    <div className="tab-panel predict-stack">
      <section className="panel-card">
        <div className="panel-head">
          <div>
            <h3>Ask Krikbuzz AI</h3>
            <span className="panel-sub">Cites exact match snapshot · Refuses unrecorded facts</span>
          </div>
          <span className="rule-badge">Evidence-Backed</span>
        </div>

        <div className="quick-chips" style={{ marginBottom: '0.85rem' }}>
          {SAMPLE_QUESTIONS.map((q) => (
            <button
              key={q}
              type="button"
              className="chip-btn"
              disabled={loading}
              onClick={() => void submitQuestion(q)}
            >
              {q}
            </button>
          ))}
        </div>

        <div className="ask-thread" ref={threadRef} aria-label="Ask AI conversation">
          {turns.length === 0 ? (
            <div className="empty-card">
              Ask a question below or tap a quick prompt above to inspect live match facts.
            </div>
          ) : (
            turns.map((turn) =>
              turn.role === 'user' ? (
                <div key={turn.id} className="ask-msg-row ask-msg-user">
                  <div className="ask-bubble-user">
                    <div className="ask-bubble-meta">
                      <span>You</span>
                      <span>{turn.timestamp}</span>
                    </div>
                    <p className="ask-bubble-text">{turn.text}</p>
                  </div>
                </div>
              ) : (
                <div key={turn.id} className="ask-msg-row ask-msg-ai">
                  <div className={`ask-bubble-ai ${turn.isError ? 'ask-bubble-error' : ''}`}>
                    <div className="ask-bubble-meta">
                      <span className="snapshot-pill">
                        Krikbuzz AI
                        {turn.response?.asOfSeq !== undefined
                          ? ` · As of ball #${turn.response.asOfSeq}`
                          : ''}
                      </span>
                      <div className="ask-bubble-actions">
                        {voice.ttsSupported && !turn.isError && (
                          <>
                            <button
                              type="button"
                              className="btn-ghost-xs"
                              onClick={() =>
                                voice.speaking
                                  ? voice.stopSpeaking()
                                  : voice.speakAnswer(turn.text)
                              }
                              disabled={voice.muted && !voice.speaking}
                            >
                              {voice.speaking ? 'Stop' : 'Read'}
                            </button>
                            <button
                              type="button"
                              className="btn-ghost-xs"
                              onClick={() => {
                                if (!voice.muted && voice.speaking) voice.stopSpeaking();
                                voice.setMuted((m) => !m);
                              }}
                            >
                              {voice.muted ? 'Unmute' : 'Mute'}
                            </button>
                          </>
                        )}
                        {turn.response?.evidence && turn.response.evidence.length > 0 && (
                          <button
                            type="button"
                            className="btn-ghost-xs"
                            aria-expanded={Boolean(expandedEvidence[turn.id])}
                            onClick={() =>
                              setExpandedEvidence((prev) => ({
                                ...prev,
                                [turn.id]: !prev[turn.id]
                              }))
                            }
                          >
                            {expandedEvidence[turn.id] ? 'Hide evidence' : 'Evidence'}
                          </button>
                        )}
                      </div>
                    </div>

                    <p className="ask-bubble-text">{turn.text}</p>

                    {expandedEvidence[turn.id] &&
                      turn.response?.evidence &&
                      turn.response.evidence.length > 0 && (
                        <div className="evidence-grid">
                          {turn.response.evidence.map((ev) => (
                            <div key={ev.factId} className="evidence-chip">
                              <span className="ev-label">{ev.label}</span>
                              <strong className="ev-val">{ev.value}</strong>
                            </div>
                          ))}
                        </div>
                      )}

                    {!turn.isError && turn.id === turns[turns.length - 1]?.id && (
                      <div className="followup-row">
                        <span className="ev-label">Follow-up:</span>
                        {['Compare top 2 batters', 'Last over runs', 'Required run rate']
                          .filter((fq) => fq.toLowerCase() !== turns[turns.length - 2]?.text.toLowerCase())
                          .map((fq) => (
                            <button
                              key={fq}
                              type="button"
                              className="chip-btn"
                              disabled={loading}
                              onClick={() => void submitQuestion(fq)}
                            >
                              {fq}
                            </button>
                          ))}
                      </div>
                    )}
                  </div>
                </div>
              )
            )
          )}

          {loading && (
            <div className="ask-msg-row ask-msg-ai">
              <div className="ask-bubble-ai">
                <span className="muted-inline">Checking recorded match data...</span>
              </div>
            </div>
          )}
        </div>

        {voice.listening && (
          <div className="voice-status" role="status" style={{ marginTop: '0.75rem' }}>
            Listening... {voice.transcript ? `"${voice.transcript}"` : 'Speak your question'}
          </div>
        )}

        {voice.voiceError && (
          <div className="alert-error" role="alert" style={{ marginTop: '0.75rem' }}>
            {voice.voiceError}
          </div>
        )}

        <form
          onSubmit={handleSubmit}
          className="ask-form"
          style={{ marginTop: '0.75rem', marginBottom: 0 }}
        >
          <input
            type="text"
            value={draft}
            onChange={(e) => onDraftChange(e.target.value)}
            placeholder="Ask about score, top scorer, wickets, pitch..."
            maxLength={300}
            disabled={loading}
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
              {voice.listening ? 'Stop' : 'Voice'}
            </button>
          )}
          <button type="submit" className="btn-primary" disabled={loading || !draft.trim()}>
            {loading ? '...' : 'Ask'}
          </button>
        </form>
      </section>

      <section className="panel-card">
        <div className="panel-head">
          <h3>Innings Highlights</h3>
          <span className="panel-sub">AI Summary</span>
        </div>
        {summaries.length === 0 ? (
          <div className="empty-card">
            Three evidence-backed highlights appear automatically when an innings completes.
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
