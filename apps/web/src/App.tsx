import { useCallback, useEffect, useState, type MouseEvent } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import { AskTab } from './components/AskTab.js';
import { AuthModal } from './components/AuthModal.js';
import { ChatTab } from './components/ChatTab.js';
import { HeroBanner } from './components/HeroBanner.js';
import { BellIcon, BrandCrestIcon, SlidersIcon, UserIcon } from './components/Icons.js';
import { LiveFeedTab } from './components/LiveFeedTab.js';
import { PredictTab } from './components/PredictTab.js';
import { ScoreboardHero } from './components/ScoreboardHero.js';
import { ScorecardTab } from './components/ScorecardTab.js';
import { useAuth } from './hooks/useAuth.js';
import { useMatchStream } from './hooks/useMatchStream.js';
import { useWicketPush } from './hooks/useWicketPush.js';

type AppRoute = 'home' | 'commentary' | 'scorecard' | 'predict' | 'chat' | 'ask';

const NAV_ITEMS: Array<{ route: AppRoute; path: string; label: string }> = [
  { route: 'home', path: '/', label: 'Home' },
  { route: 'commentary', path: '/commentary', label: 'Commentary' },
  { route: 'scorecard', path: '/scorecard', label: 'Scorecard' },
  { route: 'predict', path: '/predict', label: 'Predictions' },
  { route: 'chat', path: '/chat', label: 'Fan Chat' },
  { route: 'ask', path: '/ask', label: 'Ask AI' }
];

function pathToRoute(pathname: string): AppRoute {
  const clean = pathname.replace(/\/+$/, '') || '/';
  switch (clean) {
    case '/commentary':
      return 'commentary';
    case '/scorecard':
      return 'scorecard';
    case '/predict':
      return 'predict';
    case '/chat':
      return 'chat';
    case '/ask':
      return 'ask';
    default:
      return 'home';
  }
}

function routeToPath(route: AppRoute): string {
  return NAV_ITEMS.find((item) => item.route === route)?.path ?? '/';
}

export function App() {
  const [route, setRoute] = useState<AppRoute>(() => pathToRoute(window.location.pathname));
  const [authModalMode, setAuthModalMode] = useState<'login' | 'signup' | null>(null);
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  const [chatDraft, setChatDraft] = useState('');
  const [askDraft, setAskDraft] = useState('');

  const auth = useAuth();
  const stream = useMatchStream('demo');
  const push = useWicketPush(auth.token);

  useEffect(() => {
    const onPopState = () => {
      setRoute(pathToRoute(window.location.pathname));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = useCallback((nextRoute: AppRoute) => {
    const targetPath = routeToPath(nextRoute);
    if (window.location.pathname !== targetPath) {
      window.history.pushState({}, '', targetPath);
    }
    setRoute(nextRoute);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleLinkClick = (e: MouseEvent<HTMLAnchorElement>, nextRoute: AppRoute) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    navigate(nextRoute);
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

  const currentOverNum = latestBall
    ? latestBall.over
    : stream.match
      ? Math.floor(stream.match.score.legalBalls / 6) + 1
      : 1;

  return (
    <MotionConfig reducedMotion="user">
      <div className="app-root">
      <a href="#main-content" className="skip-link">
        Skip to match content
      </a>

      <header className="top-bar">
        <div className="top-bar-inner">
          <a
            href="/"
            className="brand-group brand-link"
            onClick={(e) => handleLinkClick(e, 'home')}
          >
            <BrandCrestIcon className="brand-crest" />
            <div className="brand-text">
              <span className="brand-title">
                Krikbuzz <span className="brand-title-accent">Live</span>
              </span>
              <span className="brand-sub">Match Centre</span>
            </div>
          </a>

          <nav className="header-nav" aria-label="Primary navigation">
            {NAV_ITEMS.map((item) => {
              const active = route === item.route;
              return (
                <a
                  key={item.route}
                  href={item.path}
                  aria-current={active ? 'page' : undefined}
                  className={`header-nav-link ${active ? 'active' : ''}`}
                  onClick={(e) => handleLinkClick(e, item.route)}
                >
                  {item.label}
                </a>
              );
            })}
          </nav>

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
                Sign In
              </button>
            )}
          </div>
        </div>

        {/* Accessible secondary diagnostics & alerts bar */}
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
              key={route}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2, ease: 'easeOut' }}
            >
              {route === 'home' ? (
              <>
                <HeroBanner
                  match={stream.match}
                  onJumpToCommentary={() => navigate('commentary')}
                  onJumpToAsk={() => navigate('ask')}
                />

                <ScoreboardHero match={stream.match} balls={stream.balls} />

                <section className="hub-section" aria-label="Match Centre Sections">
                  <div className="hub-header">
                    <div>
                      <h2 className="hub-title">Explore Match Centre</h2>
                      <p className="hub-subtitle">
                        Open any dedicated section below while your live feed stays connected.
                      </p>
                    </div>
                    <span className="badge-demo">Simulated demo</span>
                  </div>

                  <div className="hub-grid">
                    <article className="hub-card hub-card-with-media">
                      <div className="hub-card-media">
                        <img
                          src="/images/cricket-action.jpg"
                          alt="Cricket batter hitting a lofted boundary shot under stadium floodlights"
                          loading="lazy"
                        />
                      </div>
                      <div className="hub-card-top">
                        <span className="hub-kicker">Ball-by-Ball</span>
                        <span className="hub-pill">Over {currentOverNum}</span>
                      </div>
                      <h3>Live Commentary</h3>
                      <p>
                        Over-by-over deliveries with wicket, boundary, and extra tags plus AI
                        match commentary.
                      </p>
                      <button
                        type="button"
                        className="btn-primary"
                        onClick={() => navigate('commentary')}
                      >
                        Open Commentary →
                      </button>
                    </article>

                    <article className="hub-card hub-card-with-media">
                      <div className="hub-card-media">
                        <img
                          src="/images/stadium-hero.jpg"
                          alt="Floodlit cricket stadium outfield and central pitch"
                          loading="lazy"
                        />
                      </div>
                      <div className="hub-card-top">
                        <span className="hub-kicker">Statistics</span>
                        <span className="hub-pill">
                          {stream.match.score.runs}/{stream.match.score.wickets}
                        </span>
                      </div>
                      <h3>Scorecard & Chart</h3>
                      <p>
                        Batting & bowling tables, active crease markers, and runs-per-over
                        Manhattan chart.
                      </p>
                      <button
                        type="button"
                        className="btn-primary"
                        onClick={() => navigate('scorecard')}
                      >
                        Open Scorecard →
                      </button>
                    </article>

                    <article className="hub-card hub-card-with-media">
                      <div className="hub-card-media">
                        <img
                          src="/images/predictions.svg"
                          alt="Cricket ball and illuminated stumps on night pitch"
                          loading="lazy"
                        />
                      </div>
                      <div className="hub-card-top">
                        <span className="hub-kicker">Contest</span>
                        <span className="hub-pill">
                          {stream.leaderboard.length} ranked
                        </span>
                      </div>
                      <h3>Over Predictions</h3>
                      <p>
                        Predict runs in upcoming overs (Exact 10 pts · Adjacent 3 pts) and climb
                        the leaderboard.
                      </p>
                      <button
                        type="button"
                        className="btn-outline"
                        onClick={() => navigate('predict')}
                      >
                        Open Predictions →
                      </button>
                    </article>

                    <article className="hub-card hub-card-with-media">
                      <div className="hub-card-media">
                        <img
                          src="/images/fan-chat.jpg"
                          alt="Excited cricket fans cheering in packed stadium stands at night"
                          loading="lazy"
                        />
                      </div>
                      <div className="hub-card-top">
                        <span className="hub-kicker">Community</span>
                        <span className="hub-pill">{stream.chatMessages.length} msgs</span>
                      </div>
                      <h3>Live Fan Chat</h3>
                      <p>
                        Join the AI-moderated match discussion with real-time delivery across
                        connected fans.
                      </p>
                      <button
                        type="button"
                        className="btn-outline"
                        onClick={() => navigate('chat')}
                      >
                        Open Fan Chat →
                      </button>
                    </article>

                    <article className="hub-card hub-card-with-media hub-card-highlight">
                      <div className="hub-card-media">
                        <img
                          src="/images/ask-ai.jpg"
                          alt="Aerial night view of a cricket stadium with broadcast analytics lighting"
                          loading="lazy"
                        />
                      </div>
                      <div className="hub-card-top">
                        <span className="hub-kicker">Assistant</span>
                        <span className="hub-pill">Ball #{stream.lastAppliedSeq}</span>
                      </div>
                      <h3>Ask Krikbuzz AI</h3>
                      <p>
                        Ask questions about live scores, top performers, and pitch conditions with
                        evidence citations.
                      </p>
                      <button
                        type="button"
                        className="btn-primary"
                        onClick={() => navigate('ask')}
                      >
                        Open Ask AI →
                      </button>
                    </article>
                  </div>
                </section>
              </>
            ) : (
              <div className="subpage-shell">
                <div className="subpage-context-bar">
                  <button
                    type="button"
                    className="btn-outline-sm"
                    onClick={() => navigate('home')}
                  >
                    ← Match Home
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

                {route === 'commentary' && (
                  <LiveFeedTab
                    balls={stream.balls}
                    currentInnings={stream.match.currentInnings}
                    receipt={stream.reconnectReceipt}
                    latestSummary={stream.summaries[0] ?? null}
                    onDismissReceipt={stream.dismissReceipt}
                  />
                )}

                {route === 'scorecard' && (
                  <ScorecardTab
                    balls={stream.balls}
                    currentInnings={stream.match.currentInnings}
                    match={stream.match}
                  />
                )}

                {route === 'predict' && (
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

                {route === 'chat' && (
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

                {route === 'ask' && (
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
