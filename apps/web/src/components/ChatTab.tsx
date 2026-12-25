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
    if (!token || !draft.trim() || isOffline) return;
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
      <section className="panel-card chat-card">
        <div className="card-head">
          <div>
            <h3>Live Fan Chat</h3>
            <p className="muted-inline" style={{ fontSize: '0.8rem', margin: '0.15rem 0 0' }}>
              AI-moderated · Max 5 messages / 10s
            </p>
          </div>
          <span className="innings-pill">{messages.length} msgs</span>
        </div>

        <div className="chat-list" aria-label="Chat messages">
          {messages.length === 0 ? (
            <div className="empty-card">No messages yet. Start the match conversation!</div>
          ) : (
            messages.map((m) => {
              const isMe = user?.id === m.userId;
              const initials = m.userName.slice(0, 2).toUpperCase();
              return (
                <div key={m.id} className={`chat-bubble ${isMe ? 'is-me' : ''}`}>
                  <div className="chat-avatar" aria-hidden="true">
                    {initials}
                  </div>
                  <div className="chat-bubble-body">
                    <div className="chat-bubble-meta">
                      <span className="chat-author">{m.userName}</span>
                      <span className="chat-time">
                        {new Date(m.createdAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit'
                        })}
                      </span>
                    </div>
                    <div className="chat-text">{m.text}</div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {error && (
          <div className="alert-error" role="alert" style={{ marginTop: '0.75rem' }}>
            {error}
          </div>
        )}

        {!user ? (
          <div className="auth-prompt-card" style={{ marginTop: '0.75rem' }}>
            <button type="button" className="btn-primary" onClick={onRequireAuth}>
              Sign In to Join Chat
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="ask-form" style={{ marginTop: '0.75rem', marginBottom: 0 }}>
            <input
              type="text"
              value={draft}
              onChange={(e) => onDraftChange(e.target.value)}
              placeholder={isOffline ? 'Reconnect to send chat...' : 'Cheer for your team...'}
              maxLength={500}
              disabled={isOffline}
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
