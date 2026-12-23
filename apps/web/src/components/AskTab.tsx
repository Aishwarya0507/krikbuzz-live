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
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AskResponse | null>(null);
  const [showEvidence, setShowEvidence] = useState(true);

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
      setLoading(true);
      setError(null);

      if (isOffline && match) {
        setResult(answerOfflineFromSnapshot(trimmed, match, balls, lastAppliedSeq));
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
        if (!res.ok) {
          setError(data?.error?.message ?? 'Unable to answer question');
        } else {
          setResult(data as AskResponse);
        }
      } catch {
        if (match) {
          setResult(answerOfflineFromSnapshot(trimmed, match, balls, lastAppliedSeq));
        } else {
          setError('Network error reaching Ask service');
        }
      } finally {
        setLoading(false);
      }
    },
    [balls, isOffline, lastAppliedSeq, match, matchId]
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
    <div className="tab-panel predict-grid">
      <section className="panel-card">
        <h3>Ask the Match (Evidence-Backed)</h3>
        <p className="muted-inline" style={{ fontSize: '0.85rem' }}>
          Answers are computed from recorded PostgreSQL match data. Unsupported career or winner-certainty questions are refused.
        </p>

        <form onSubmit={handleSubmit} className="ask-form">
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
          <button type="submit" className="btn-primary" disabled={loading || !draft.trim()}>
            {loading ? 'Asking...' : 'Ask'}
          </button>
        </form>

        {!voice.supported && (
          <p className="muted-inline" style={{ fontSize: '0.78rem', marginTop: '-0.35rem' }}>
            Voice input is unavailable in this browser; text Ask is ready.
          </p>
        )}

        {voice.listening && (
          <div className="voice-status" role="status">
            Listening... {voice.transcript ? `"${voice.transcript}"` : 'Speak your question'}
          </div>
        )}

        {voice.voiceError && (
          <div className="alert-error" role="alert" style={{ marginBottom: '0.65rem' }}>
            {voice.voiceError}
          </div>
        )}

        <div className="quick-chips">
          {SAMPLE_QUESTIONS.map((q) => (
            <button
              key={q}
              type="button"
              className="chip-btn"
              onClick={() => {
                onDraftChange(q);
                void submitQuestion(q);
              }}
            >
              {q}
            </button>
          ))}
        </div>

        {error && (
          <div className="alert-error" role="alert" style={{ marginTop: '0.75rem' }}>
            {error}
          </div>
        )}

        {result && (
          <div className="ask-answer-card">
            <div className="ask-answer-top">
              <span className="snapshot-pill">
                As of ball #{result.asOfSeq ?? 0}
              </span>
              <div style={{ display: 'flex', gap: '0.35rem', alignItems: 'center' }}>
                {voice.ttsSupported && (
                  <>
                    <button
                      type="button"
                      className="btn-ghost"
                      onClick={() =>
                        voice.speaking
                          ? voice.stopSpeaking()
                          : voice.speakAnswer(result.answer)
                      }
                      disabled={voice.muted && !voice.speaking}
                    >
                      {voice.speaking ? 'Stop' : 'Read aloud'}
                    </button>
                    <button
                      type="button"
                      className="btn-ghost"
                      onClick={() => {
                        if (!voice.muted && voice.speaking) voice.stopSpeaking();
                        voice.setMuted((m) => !m);
                      }}
                    >
                      {voice.muted ? 'Unmute' : 'Mute'}
                    </button>
                  </>
                )}
                {result.evidence && result.evidence.length > 0 && (
                  <button
                    type="button"
                    className="btn-ghost"
                    onClick={() => setShowEvidence((v) => !v)}
                  >
                    {showEvidence ? 'Hide evidence' : 'Show evidence'}
                  </button>
                )}
              </div>
            </div>
            <p className="ask-answer-text">{result.answer}</p>

            {showEvidence && result.evidence && result.evidence.length > 0 && (
              <ul className="evidence-list">
                {result.evidence.map((ev) => (
                  <li key={ev.factId}>
                    <span className="muted-inline">{ev.label}:</span> <strong>{ev.value}</strong>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </section>

      <section className="panel-card">
        <h3>Innings Highlights</h3>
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
