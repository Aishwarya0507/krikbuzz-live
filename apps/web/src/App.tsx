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
import { useWicketPush } from './hooks/useWicketPush.js';

type MobileTab = 'live' | 'scorecard' | 'predict' | 'chat' | 'ask';
type LeftTab = 'live' | 'scorecard';
type RightTab = 'predict' | 'chat' | 'ask';

export function App() {
  const [mobileTab, setMobileTab] = useState<MobileTab>('live');
  const [leftTab, setLeftTab] = useState<LeftTab>('live');
  const [rightTab, setRightTab] = useState<RightTab>('predict');
  const [authModalMode, setAuthModalMode] = useState<'login' | 'signup' | null>(null);
  const [chatDraft, setChatDraft] = useState('');
  const [askDraft, setAskDraft] = useState('');

  const auth = useAuth();
  const stream = useMatchStream('demo');
  const push = useWicketPush(auth.token);

  const latestBall = stream.balls[stream.balls.length - 1];
  const milestoneAnnouncement =
    latestBall && (latestBall.dismissalType !== 'none' || latestBall.ballInOver === 6)
      ? `${stream.match?.battingTeam ?? ''} ${stream.match?.score.runs ?? 0} for ${stream.match?.score.wickets ?? 0} after ${stream.match?.score.oversDisplay ?? '0.0'} overs`
      : '';

  return (
    <div className="app-root">
      <a href="#main-content" className="skip-link">
        Skip to match content
      </a>

      <header className="top-bar">
        <div className="top-bar-inner">
          <div className="brand">
            <span className={`live-dot status-${stream.status}`} aria-hidden="true" />
            <h1>Krikbuzz Live</h1>
          </div>

          <div className="top-actions">
            <span className={`conn-pill status-${stream.status}`} role="status">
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
              title="Simulate a temporary disconnect to test lossless reconnect recovery"
            >
              {stream.manualOffline ? 'Reconnect' : 'Test Disconnect'}
            </button>

            {auth.user && push.available && (
              <button
                type="button"
                className="btn-outline"
                disabled={push.busy}
                onClick={() => void push.togglePush()}
                title="Opt in or out of background wicket notifications"
              >
                {push.subscribed ? 'Wicket Alerts: On' : 'Wicket Alerts'}
              </button>
            )}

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

      {/* Controlled screen-reader announcement only on wickets and end-of-over */}
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {milestoneAnnouncement}
      </div>

      <main id="main-content" className="main-container">
        {stream.isOffline && (
          <div className="offline-banner" role="status">
            <strong>Offline mode:</strong>{' '}
            {stream.offlineSavedAt
              ? `Showing cached scorecard saved at ${new Date(stream.offlineSavedAt).toLocaleTimeString()}. `
              : 'Live connection paused. '}
            Time-sensitive predictions and chat are disabled until you reconnect.
          </div>
        )}

        {stream.error && (
          <div className="alert-error" role="alert" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem' }}>
            <span>{stream.error}</span>
            <button type="button" className="btn-outline" onClick={() => window.location.reload()}>
              Reload
            </button>
          </div>
        )}

        {stream.status === 'loading' && !stream.match ? (
          <div className="loading-card">Loading simulated match demo...</div>
        ) : stream.match ? (
          <>
            <ScoreboardHero match={stream.match} balls={stream.balls} />

            {/* Mobile single-column tabs */}
            <div className="mobile-only">
              <nav className="tabs-bar" role="tablist" aria-label="Match sections">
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
                    role="tab"
                    aria-selected={mobileTab === key}
                    className={`tab-btn ${mobileTab === key ? 'active' : ''}`}
                    onClick={() => setMobileTab(key)}
                  >
                    {label}
                  </button>
                ))}
              </nav>

              {mobileTab === 'live' && (
                <LiveFeedTab
                  balls={stream.balls}
                  currentInnings={stream.match.currentInnings}
                  receipt={stream.reconnectReceipt}
                  latestSummary={stream.summaries[0] ?? null}
                  onDismissReceipt={stream.dismissReceipt}
                />
              )}
              {mobileTab === 'scorecard' && (
                <ScorecardTab
                  balls={stream.balls}
                  currentInnings={stream.match.currentInnings}
                  match={stream.match}
                />
              )}
              {mobileTab === 'predict' && (
                <PredictTab
                  match={stream.match}
                  user={auth.user}
                  token={auth.token}
                  isOffline={stream.isOffline}
                  leaderboard={stream.leaderboard}
                  onLeaderboardLoaded={stream.setLeaderboard}
                  onRequireAuth={() => setAuthModalMode('login')}
                />
              )}
              {mobileTab === 'chat' && (
                <ChatTab
                  matchId={stream.match.id}
                  user={auth.user}
                  token={auth.token}
                  isOffline={stream.isOffline}
                  messages={stream.chatMessages}
                  draft={chatDraft}
                  onDraftChange={setChatDraft}
                  onMessagesLoaded={stream.setChatMessages}
                  onRequireAuth={() => setAuthModalMode('login')}
                />
              )}
              {mobileTab === 'ask' && (
                <AskTab
                  matchId={stream.match.id}
                  match={stream.match}
                  balls={stream.balls}
                  lastAppliedSeq={stream.lastAppliedSeq}
                  isOffline={stream.isOffline}
                  summaries={stream.summaries}
                  draft={askDraft}
                  onDraftChange={setAskDraft}
                  onSummariesLoaded={stream.setSummaries}
                />
              )}
            </div>

            {/* Desktop side-by-side layout */}
            <div className="desktop-split">
              <div>
                <nav className="tabs-bar" role="tablist" aria-label="Feed and scorecard">
                  {(
                    [
                      ['live', 'Live Feed'],
                      ['scorecard', 'Scorecard']
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      role="tab"
                      aria-selected={leftTab === key}
                      className={`tab-btn ${leftTab === key ? 'active' : ''}`}
                      onClick={() => setLeftTab(key)}
                    >
                      {label}
                    </button>
                  ))}
                </nav>

                {leftTab === 'live' ? (
                  <LiveFeedTab
                    balls={stream.balls}
                    currentInnings={stream.match.currentInnings}
                    receipt={stream.reconnectReceipt}
                    latestSummary={stream.summaries[0] ?? null}
                    onDismissReceipt={stream.dismissReceipt}
                  />
                ) : (
                  <ScorecardTab
                    balls={stream.balls}
                    currentInnings={stream.match.currentInnings}
                    match={stream.match}
                  />
                )}
              </div>

              <div>
                <nav className="tabs-bar" role="tablist" aria-label="Predict, chat, and AI">
                  {(
                    [
                      ['predict', 'Predict & Ranks'],
                      ['chat', 'Fan Chat'],
                      ['ask', 'Ask AI']
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      role="tab"
                      aria-selected={rightTab === key}
                      className={`tab-btn ${rightTab === key ? 'active' : ''}`}
                      onClick={() => setRightTab(key)}
                    >
                      {label}
                    </button>
                  ))}
                </nav>

                {rightTab === 'predict' && (
                  <PredictTab
                    match={stream.match}
                    user={auth.user}
                    token={auth.token}
                    isOffline={stream.isOffline}
                    leaderboard={stream.leaderboard}
                    onLeaderboardLoaded={stream.setLeaderboard}
                    onRequireAuth={() => setAuthModalMode('login')}
                  />
                )}
                {rightTab === 'chat' && (
                  <ChatTab
                    matchId={stream.match.id}
                    user={auth.user}
                    token={auth.token}
                    isOffline={stream.isOffline}
                    messages={stream.chatMessages}
                    draft={chatDraft}
                    onDraftChange={setChatDraft}
                    onMessagesLoaded={stream.setChatMessages}
                    onRequireAuth={() => setAuthModalMode('login')}
                  />
                )}
                {rightTab === 'ask' && (
                  <AskTab
                    matchId={stream.match.id}
                    match={stream.match}
                    balls={stream.balls}
                    lastAppliedSeq={stream.lastAppliedSeq}
                    isOffline={stream.isOffline}
                    summaries={stream.summaries}
                    draft={askDraft}
                    onDraftChange={setAskDraft}
                    onSummariesLoaded={stream.setSummaries}
                  />
                )}
              </div>
            </div>
          </>
        ) : (
          <div className="empty-card">
            <p>Unable to load match data.</p>
            <button
              type="button"
              className="btn-primary"
              onClick={() => window.location.reload()}
            >
              Retry
            </button>
          </div>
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
