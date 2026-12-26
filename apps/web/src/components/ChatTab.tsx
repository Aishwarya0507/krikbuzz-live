import { useEffect, useState, type FormEvent } from 'react';
import { useAutoAnimate } from '@formkit/auto-animate/react';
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

function getInitial(name: string): string {
  return (name.trim()[0] ?? '?').toUpperCase();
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
  const [chatListRef] = useAutoAnimate<HTMLDivElement>({ duration: 220 });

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
    if (!token || !draft.trim() || isOffline || sending) return;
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
        <div className="panel-head">
          <div>
            <h3>Live Fan Chat</h3>
            <span className="panel-sub">AI-Moderated · Max 5 msgs / 10s</span>
          </div>
          <span className="rule-badge">{messages.length} msgs</span>
        </div>

        <div className="chat-list" ref={chatListRef} aria-label="Chat messages">
          {messages.length === 0 ? (
            <div className="empty-card">No messages yet. Start the conversation!</div>
          ) : (
            messages.map((m) => {
              const isOwn = user?.id === m.userId;
              const time = new Date(m.createdAt).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit'
              });
              return (
                <div key={m.id} className={`chat-bubble-row ${isOwn ? 'is-own' : ''}`}>
                  <div className="chat-avatar" aria-hidden="true">
                    {getInitial(m.userName)}
                  </div>
                  <div className="chat-bubble">
                    <div className="chat-bubble-meta">
                      <span className="chat-author">{isOwn ? `${m.userName} (You)` : m.userName}</span>
                      <span className="chat-time">{time}</span>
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
          <div className="auth-prompt" style={{ marginTop: '0.75rem' }}>
            <p className="muted-inline">Sign in to join the live fan conversation.</p>
            <button type="button" className="btn-primary" onClick={onRequireAuth}>
              Sign In to Chat
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="composer-stack" style={{ marginTop: '0.75rem' }}>
            <div className="ask-form" style={{ marginBottom: 0 }}>
              <input
                type="text"
                value={draft}
                onChange={(e) => onDraftChange(e.target.value)}
                placeholder={isOffline ? 'Chat paused while offline' : 'Cheer for your team...'}
                maxLength={500}
                disabled={isOffline || sending}
                aria-label="Chat message"
              />
              <button
                type="submit"
                className="btn-primary"
                disabled={isOffline || sending || !draft.trim()}
              >
                {isOffline ? 'Offline' : sending ? 'Sending...' : 'Send'}
              </button>
            </div>
            <div className="composer-meta">
              <span>Moderated for abuse & spam</span>
              <span>{draft.length}/500</span>
            </div>
          </form>
        )}
      </section>
    </div>
  );
}
