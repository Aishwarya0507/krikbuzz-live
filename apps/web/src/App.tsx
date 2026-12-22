import { useState } from 'react';
import { AskTab } from './components/AskTab.js';
import { AuthModal } from './components/AuthModal.js';
import { ChatTab } from './components/ChatTab.js';
import { LiveFeedTab } from './components/LiveFeedTab.js';
import { PredictTab } from './components/PredictTab.js';
import { ScoreboardHero } from './components/ScoreboardHero.js';
import { ScorecardTab } from './components/ScorecardTab.js';
import { useAuth } from './hooks/useAuth.js';
import { useMatchStream } from './hooks/useMatchStream.js';

type TabKey = 'live' | 'scorecard' | 'predict' | 'chat' | 'ask';

export function App() {
  const [activeTab, setActiveTab] = useState<TabKey>('live');
  const [authModalMode, setAuthModalMode] = useState<'login' | 'signup' | null>(null);
  const [chatDraft, setChatDraft] = useState('');

  const auth = useAuth();
  const stream = useMatchStream('demo');

  return (
    <div className="app-root">
      <header className="top-bar">
        <div className="top-bar-inner">
          <div className="brand">
            <span className={`live-dot status-${stream.status}`} aria-hidden="true" />
            <h1>Krikbuzz Live</h1>
          </div>

          <div className="top-actions">
            <span className={`conn-pill status-${stream.status}`} aria-live="polite">
              {stream.status === 'live'
                ? `Live · #${stream.lastAppliedSeq}`
                : stream.status === 'catching_up'
                  ? 'Catching up...'
                  : stream.status === 'reconnecting'
                    ? 'Reconnecting...'
                    : stream.status === 'paused_offline'
                      ? 'Paused offline'
                      : stream.status === 'loading'
                        ? 'Loading...'
                        : 'Offline'}
            </span>

            <button
              type="button"
              className="btn-outline"
              onClick={stream.toggleSimulatedOffline}
              title="Test reconnect recovery"
            >
              {stream.manualOffline ? 'Reconnect' : 'Go Offline'}
            </button>

            {auth.user ? (
              <div className="user-pill">
                <span>{auth.user.name}</span>
                <button type="button" className="btn-ghost" onClick={() => void auth.logout()}>
                  Logout
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="btn-primary-sm"
                onClick={() => setAuthModalMode('login')}
              >
                Sign In
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="main-container">
        {stream.error && (
          <div className="alert-error" role="alert">
            {stream.error}
          </div>
        )}

        {stream.status === 'loading' && !stream.match ? (
          <div className="loading-card">Loading simulated match demo...</div>
        ) : stream.match ? (
          <>
            <ScoreboardHero match={stream.match} balls={stream.balls} />

            <nav className="tabs-bar" aria-label="Match sections">
              {(
                [
                  ['live', 'Live'],
                  ['scorecard', 'Scorecard'],
                  ['predict', 'Predict'],
                  ['chat', 'Chat'],
                  ['ask', 'Ask AI']
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className={`tab-btn ${activeTab === key ? 'active' : ''}`}
                  onClick={() => setActiveTab(key)}
                >
                  {label}
                </button>
              ))}
            </nav>

            {activeTab === 'live' && (
              <LiveFeedTab
                balls={stream.balls}
                receipt={stream.reconnectReceipt}
                onDismissReceipt={stream.dismissReceipt}
              />
            )}

            {activeTab === 'scorecard' && (
              <ScorecardTab balls={stream.balls} currentInnings={stream.match.currentInnings} />
            )}

            {activeTab === 'predict' && (
              <PredictTab
                match={stream.match}
                user={auth.user}
                token={auth.token}
                leaderboard={stream.leaderboard}
                onLeaderboardLoaded={stream.setLeaderboard}
                onRequireAuth={() => setAuthModalMode('login')}
              />
            )}

            {activeTab === 'chat' && (
              <ChatTab
                matchId={stream.match.id}
                user={auth.user}
                token={auth.token}
                messages={stream.chatMessages}
                draft={chatDraft}
                onDraftChange={setChatDraft}
                onMessagesLoaded={stream.setChatMessages}
                onRequireAuth={() => setAuthModalMode('login')}
              />
            )}

            {activeTab === 'ask' && (
              <AskTab
                matchId={stream.match.id}
                summaries={stream.summaries}
                onSummariesLoaded={stream.setSummaries}
              />
            )}
          </>
        ) : (
          <div className="empty-card">Unable to load match data.</div>
        )}
      </main>

      {authModalMode && (
        <AuthModal
          initialMode={authModalMode}
          error={auth.error}
          onClose={() => setAuthModalMode(null)}
          onLogin={auth.login}
          onSignup={auth.signup}
          onClearError={auth.clearError}
        />
      )}
    </div>
  );
}
