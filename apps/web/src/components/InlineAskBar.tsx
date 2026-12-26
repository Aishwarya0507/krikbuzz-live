import { useCallback, useState, type FormEvent } from 'react';
import type { AskResponse } from '@krikbuzz/shared';
import { useVoiceAsk } from '../hooks/useVoiceAsk.js';
import { answerOfflineFromSnapshot } from '../lib/offlineAsk.js';
import type { FeedBall, MatchViewInfo } from '../lib/streamReducer.js';

interface InlineAskBarProps {
  matchId: string;
  match: MatchViewInfo;
  balls: FeedBall[];
  lastAppliedSeq: number;
  isOffline: boolean;
  draft: string;
  onDraftChange: (val: string) => void;
}

export function InlineAskBar({
  matchId,
  match,
  balls,
  lastAppliedSeq,
  isOffline,
  draft,
  onDraftChange
}: InlineAskBarProps) {
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<{
    question: string;
    answer: string;
    response?: AskResponse;
    isError?: boolean;
  } | null>(null);

  const submitQuestion = useCallback(
    async (q: string) => {
      const trimmed = q.trim();
      if (!trimmed || loading) return;
      setLoading(true);
      onDraftChange('');

      if (isOffline) {
        const offlineRes = answerOfflineFromSnapshot(trimmed, match, balls, lastAppliedSeq);
        setResult({ question: trimmed, answer: offlineRes.answer, response: offlineRes });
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
          setResult({
            question: trimmed,
            answer: data?.error?.message ?? 'Unable to answer question',
            isError: true
          });
        } else {
          const parsed = data as AskResponse;
          setResult({ question: trimmed, answer: parsed.answer, response: parsed });
        }
      } catch {
        const offlineRes = answerOfflineFromSnapshot(trimmed, match, balls, lastAppliedSeq);
        setResult({ question: trimmed, answer: offlineRes.answer, response: offlineRes });
      } finally {
        setLoading(false);
      }
    },
    [balls, isOffline, lastAppliedSeq, loading, match, matchId, onDraftChange]
  );

  const voice = useVoiceAsk((spoken) => {
    onDraftChange(spoken);
    void submitQuestion(spoken);
  });

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void submitQuestion(draft);
  };

  return (
    <section className="inline-ask-wrap" aria-label="Ask the match">
      <form onSubmit={handleSubmit} className="inline-ask-bar">
        <span className="inline-ask-label">
          <svg className="icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z" />
          </svg>
          Ask the match
        </span>

        <input
          type="text"
          className="inline-ask-input"
          value={draft}
          onChange={(e) => onDraftChange(e.target.value)}
          placeholder="Who is the top scorer?"
          maxLength={300}
          disabled={loading}
          aria-label="Ask the match a question"
        />

        {voice.supported && (
          <button
            type="button"
            className={`inline-ask-mic ${voice.listening ? 'active' : ''}`}
            onClick={voice.listening ? voice.stopListening : voice.startListening}
            aria-label={voice.listening ? 'Stop voice input' : 'Ask using microphone'}
            title="Ask using microphone"
          >
            <svg className="icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z" />
              <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
              <line x1="12" y1="19" x2="12" y2="22" />
            </svg>
          </button>
        )}

        <button
          type="submit"
          className="inline-ask-submit"
          disabled={loading || !draft.trim()}
          aria-label="Submit question"
        >
          {loading ? '…' : '↑'}
        </button>
      </form>

      {(result || loading || voice.voiceError) && (
        <div className="inline-ask-result">
          {loading ? (
            <span className="muted-inline">Checking recorded match data...</span>
          ) : voice.voiceError ? (
            <span className="alert-error">{voice.voiceError}</span>
          ) : result ? (
            <div>
              <div className="inline-ask-result-head">
                <span className="inline-ask-q">“{result.question}”</span>
                <div className="inline-ask-meta">
                  {result.response?.asOfSeq !== undefined && (
                    <span className="snapshot-pill">As of ball #{result.response.asOfSeq}</span>
                  )}
                  <button
                    type="button"
                    className="btn-ghost-xs"
                    onClick={() => setResult(null)}
                  >
                    Close
                  </button>
                </div>
              </div>
              <p className="inline-ask-a">{result.answer}</p>
              {result.response?.evidence && result.response.evidence.length > 0 && (
                <div className="evidence-grid">
                  {result.response.evidence.map((ev) => (
                    <div key={ev.factId} className="evidence-chip">
                      <span className="ev-label">{ev.label}</span>
                      <strong className="ev-val">{ev.value}</strong>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : null}
        </div>
      )}
    </section>
  );
}
