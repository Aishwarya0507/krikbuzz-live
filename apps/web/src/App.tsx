import { useCallback, useEffect, useState, type MouseEvent } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import { AskTab } from './components/AskTab.js';
import { AuthModal } from './components/AuthModal.js';
import { ChatTab } from './components/ChatTab.js';
import { BellIcon, BrandCrestIcon, SlidersIcon, UserIcon } from './components/Icons.js';
import { InlineAskBar } from './components/InlineAskBar.js';
import { LiveFeedTab } from './components/LiveFeedTab.js';
import { PredictTab } from './components/PredictTab.js';
import { ScoreboardHero } from './components/ScoreboardHero.js';
import { ScorecardTab } from './components/ScorecardTab.js';
import { useAuth } from './hooks/useAuth.js';
import { useMatchStream } from './hooks/useMatchStream.js';
import { useWicketPush } from './hooks/useWicketPush.js';

type TopPage = 'match' | 'leaderboard';
type CentreTab = 'live' | 'scorecard' | 'ask';

function resolveInitialState(pathname: string): { page: TopPage; tab: CentreTab } {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/leaderboard' || clean === '/predict') {
    return { page: 'leaderboard', tab: 'live' };
  }
  if (clean === '/scorecard') return { page: 'match', tab: 'scorecard' };
  if (clean === '/ask') return { page: 'match', tab: 'ask' };
  return { page: 'match', tab: 'live' };
}

export function App() {
  const initial = resolveInitialState(window.location.pathname);
  const [page, setPage] = useState<TopPage>(initial.page);
  const [centreTab, setCentreTab] = useState<CentreTab>(initial.tab);
  const [authModalMode, setAuthModalMode] = useState<'login' | 'signup' | null>(null);
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  const [chatDraft, setChatDraft] = useState('');
  const [askDraft, setAskDraft] = useState('');

  const auth = useAuth();
  const stream = useMatchStream('demo');
  const push = useWicketPush(auth.token);

  useEffect(() => {
    const onPopState = () => {
      const next = resolveInitialState(window.location.pathname);
      setPage(next.page);
      setCentreTab(next.tab);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigatePage = useCallback((nextPage: TopPage, nextTab?: CentreTab) => {
    const targetPath =
      nextPage === 'leaderboard'
        ? '/leaderboard'
        : nextTab === 'scorecard'
          ? '/scorecard'
          : nextTab === 'ask'
            ? '/ask'
            : '/';
    if (window.location.pathname !== targetPath) {
      window.history.pushState({}, '', targetPath);
    }
    setPage(nextPage);
    if (nextTab) setCentreTab(nextTab);
  }, []);

  const handleNavClick = (e: MouseEvent<HTMLAnchorElement>, nextPage: TopPage) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    navigatePage(nextPage);
  };

  const latestBall = stream.balls[stream.balls.length - 1];
  const milestoneAnnouncement =
    latestBall && latestBall.dismissalType !== 'none'
      ? `Wicket: ${latestBall.dismissedPlayer ?? latestBall.striker} out.`
      : latestBall && (latestBall.batterRuns === 4 || latestBall.batterRuns === 6)
        ? `Boundary: ${latestBall.batterRuns} runs by ${latestBall.striker}.`
        : '';

  const connLabel =
    stream.status === 'live'
      ? `Live · #${stream.lastAppliedSeq}`
      : stream.status === 'catching_up'
        ? 'Catching up...'
        : stream.status === 'reconnecting'
          ? 'Reconnecting...'
          : stream.status === 'paused_offline'
            ? 'Offline'
            : stream.status === 'loading'
              ? 'Connecting...'
              : 'Disconnected';

  return (
    <MotionConfig reducedMotion="user">
      <div className="app-root">
        <a href="#main-content" className="skip-link">
          Skip to match content
        </a>

        <header className="top-bar">
          <div className="top-bar-inner">
            <div className="header-left-cluster">
              <a
                href="/"
                className="brand-group brand-link"
                onClick={(e) => handleNavClick(e, 'match')}
              >
                <BrandCrestIcon className="brand-crest" />
                <span className="brand-title">
                  Krikbuzz <span className="brand-accent">Live</span>
                </span>
              </a>

              <nav className="header-nav" aria-label="Primary navigation">
                <a
                  href="/"
                  aria-current={page === 'match' ? 'page' : undefined}
                  className={`header-nav-link ${page === 'match' ? 'active' : ''}`}
                  onClick={(e) => handleNavClick(e, 'match')}
                >
                  Match centre
                </a>
                <a
                  href="/leaderboard"
                  aria-current={page === 'leaderboard' ? 'page' : undefined}
                  className={`header-nav-link ${page === 'leaderboard' ? 'active' : ''}`}
                  onClick={(e) => handleNavClick(e, 'leaderboard')}
                >
                  Leaderboard
                </a>
              </nav>
            </div>

            <div className="top-actions">
              <span className={`conn-pill status-${stream.status}`} role="status">
                <span className="conn-dot" aria-hidden="true" />
                {connLabel}
              </span>

              <button
                type="button"
                className="btn-icon-text"
                aria-expanded={showDiagnostics}
                onClick={() => setShowDiagnostics((v) => !v)}
                title="Stream diagnostics & alert settings"
              >
                <SlidersIcon className="icon-sm" />
                <span className="hide-xs">Tools</span>
              </button>

              {auth.user ? (
                <div className="user-pill">
                  <UserIcon className="icon-sm" />
                  <span className="user-name">{auth.user.name}</span>
                  <button type="button" className="btn-ghost-sm" onClick={() => void auth.logout()}>
                    Logout
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  className="btn-primary-sm"
                  onClick={() => setAuthModalMode('login')}
                >
                  Sign in
                </button>
              )}
            </div>
          </div>

          <AnimatePresence>
            {showDiagnostics && (
              <motion.div
                className="diag-bar"
                role="region"
                aria-label="Stream diagnostics and alerts"
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.2, ease: 'easeOut' }}
                style={{ overflow: 'hidden' }}
              >
                <div className="diag-bar-inner">
                  <div className="diag-meta">
                    <span>
                      Cursor: <strong>seq #{stream.lastAppliedSeq}</strong>
                    </span>
                    <span>
                      Transport: <strong>WebSocket (/ws)</strong>
                    </span>
                  </div>
                  <div className="diag-controls">
                    <button
                      type="button"
                      className="btn-outline-sm"
                      onClick={stream.toggleSimulatedOffline}
                    >
                      {stream.manualOffline ? 'Reconnect Stream' : 'Test Disconnect'}
                    </button>

                    {auth.user && push.available && (
                      <button
                        type="button"
                        className="btn-outline-sm"
                        disabled={push.busy}
                        onClick={() => void push.togglePush()}
                      >
                        <BellIcon className="icon-sm" />
                        {push.subscribed ? 'Wicket Alerts: On' : 'Enable Wicket Alerts'}
                      </button>
                    )}
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </header>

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
            <div
              className="alert-error"
              role="alert"
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '0.75rem'
              }}
            >
              <span>{stream.error}</span>
              <button type="button" className="btn-outline-sm" onClick={() => window.location.reload()}>
                Reload
              </button>
            </div>
          )}

          {stream.status === 'loading' && !stream.match ? (
            <div className="loading-card">Loading simulated match demo...</div>
          ) : stream.match ? (
            <AnimatePresence mode="wait">
              <motion.div
                key={page}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.2, ease: 'easeOut' }}
              >
                {page === 'match' ? (
                  <>
                    <ScoreboardHero
                      match={stream.match}
                      balls={stream.balls}
                      manualOffline={stream.manualOffline}
                      onToggleOffline={stream.toggleSimulatedOffline}
                    />

                    <InlineAskBar
                      matchId={stream.match.id}
                      match={stream.match}
                      balls={stream.balls}
                      lastAppliedSeq={stream.lastAppliedSeq}
                      isOffline={stream.isOffline}
                      draft={askDraft}
                      onDraftChange={setAskDraft}
                    />

                    <div className="centre-grid">
                      {/* Left 2/3 Column: Live feed | Scorecard | Ask & Highlights */}
                      <section className="centre-card">
                        <div className="underline-tabs" role="tablist" aria-label="Match views">
                          {(
                            [
                              ['live', 'Live feed'],
                              ['scorecard', 'Scorecard'],
                              ['ask', 'AI & Highlights']
                            ] as const
                          ).map(([key, label]) => (
                            <button
                              key={key}
                              type="button"
                              role="tab"
                              aria-selected={centreTab === key}
                              className={`underline-tab ${centreTab === key ? 'active' : ''}`}
                              onClick={() => setCentreTab(key)}
                            >
                              {label}
                            </button>
                          ))}
                        </div>

                        {centreTab === 'live' && (
                          <LiveFeedTab
                            balls={stream.balls}
                            currentInnings={stream.match.currentInnings}
                            receipt={stream.reconnectReceipt}
                            latestSummary={stream.summaries[0] ?? null}
                            onDismissReceipt={stream.dismissReceipt}
                          />
                        )}

                        {centreTab === 'scorecard' && (
                          <ScorecardTab
                            balls={stream.balls}
                            currentInnings={stream.match.currentInnings}
                            match={stream.match}
                          />
                        )}

                        {centreTab === 'ask' && (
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
                      </section>

                      {/* Right 1/3 Column: Predict next over + Fan chat */}
                      <aside className="centre-sidebar" aria-label="Predictions and Fan Chat">
                        <PredictTab
                          match={stream.match}
                          user={auth.user}
                          token={auth.token}
                          isOffline={stream.isOffline}
                          leaderboard={stream.leaderboard}
                          onLeaderboardLoaded={stream.setLeaderboard}
                          onRequireAuth={() => setAuthModalMode('login')}
                        />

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
                      </aside>
                    </div>
                  </>
                ) : (
                  <div className="subpage-shell">
                    <div className="subpage-context-bar">
                      <button
                        type="button"
                        className="btn-outline-sm"
                        onClick={() => navigatePage('match')}
                      >
                        ← Back to Match centre
                      </button>
                      <div className="subpage-score-summary">
                        <strong>{stream.match.battingTeam}</strong>
                        <span className="subpage-score-nums">
                          {stream.match.score.runs}/{stream.match.score.wickets} (
                          {stream.match.score.oversDisplay} ov)
                        </span>
                        <span className="badge-demo">Simulated demo</span>
                      </div>
                    </div>

                    <PredictTab
                      match={stream.match}
                      user={auth.user}
                      token={auth.token}
                      isOffline={stream.isOffline}
                      leaderboard={stream.leaderboard}
                      onLeaderboardLoaded={stream.setLeaderboard}
                      onRequireAuth={() => setAuthModalMode('login')}
                    />
                  </div>
                )}
              </motion.div>
            </AnimatePresence>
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
    </MotionConfig>
  );
}
