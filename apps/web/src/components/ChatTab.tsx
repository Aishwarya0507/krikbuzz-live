import { useEffect, useState, type FormEvent } from 'react';
import type { ChatMessage, PublicUser } from '@krikbuzz/shared';

interface ChatTabProps {
  matchId: string;
  user: PublicUser | null;
  token: string | null;
  isOffline?: boolean;
  messages: ChatMessage[];
  draft: string;
  onDraftChange: (val: string) => void;
  onMessagesLoaded: (msgs: ChatMessage[]) => void;
  onRequireAuth: () => void;
}

export function ChatTab({
  matchId,
  user,
  token,
  isOffline = false,
  messages,
  draft,
  onDraftChange,
  onMessagesLoaded,
  onRequireAuth
}: ChatTabProps) {
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch(`/api/matches/${encodeURIComponent(matchId)}/chat`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.messages) {
          onMessagesLoaded(data.messages as ChatMessage[]);
        }
      })
      .catch(() => {
        // ignore initial load error
      });
  }, [matchId, onMessagesLoaded]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!token || !draft.trim()) return;
    setSending(true);
    setError(null);
    try {
      const res = await fetch(`/api/matches/${encodeURIComponent(matchId)}/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ text: draft.trim() })
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error?.message ?? 'Unable to send message');
      } else {
        onDraftChange('');
      }
    } catch {
      setError('Network error sending chat message');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="tab-panel">
      <section className="panel-card">
        <h3>Live Fan Chat</h3>
        <p className="muted-inline" style={{ fontSize: '0.82rem', marginTop: '-0.3rem' }}>
          AI-moderated · Max 5 messages per 10 seconds.
        </p>

        <div className="chat-list" aria-label="Chat messages">
          {messages.length === 0 ? (
            <div className="empty-card">No messages yet. Say hello!</div>
          ) : (
            messages.map((m) => (
              <div key={m.id} className="chat-item">
                <span className="chat-author">{m.userName}:</span>{' '}
                <span className="chat-text">{m.text}</span>
              </div>
            ))
          )}
        </div>

        {error && (
          <div className="alert-error" role="alert" style={{ marginTop: '0.75rem' }}>
            {error}
          </div>
        )}

        {!user ? (
          <div className="auth-prompt" style={{ marginTop: '0.75rem' }}>
            <button type="button" className="btn-primary" onClick={onRequireAuth}>
              Sign In to Chat
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="ask-form" style={{ marginTop: '0.75rem', marginBottom: 0 }}>
            <input
              type="text"
              value={draft}
              onChange={(e) => onDraftChange(e.target.value)}
              placeholder="Cheer for your team..."
              maxLength={500}
              aria-label="Chat message"
            />
            <button type="submit" className="btn-primary" disabled={isOffline || sending || !draft.trim()}>
              {isOffline ? 'Offline' : sending ? 'Sending...' : 'Send'}
            </button>
          </form>
        )}
      </section>
    </div>
  );
}
