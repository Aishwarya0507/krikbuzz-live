import { useState } from 'react';
import NumberFlow from '@number-flow/react';
import { motion } from 'framer-motion';
import type { MatchViewInfo } from '../lib/streamReducer.js';
import { MapPinIcon } from './Icons.js';
import { TeamBadge } from './TeamBadge.js';

interface HeroBannerProps {
  match: MatchViewInfo;
  onJumpToCommentary: () => void;
  onJumpToAsk: () => void;
}

export function HeroBanner({ match, onJumpToCommentary, onJumpToAsk }: HeroBannerProps) {
  const [imgFailed, setImgFailed] = useState(false);

  const isTeamABatting = match.battingTeam === match.teamA;
  const crrNum = Number(match.score.runRate) || 0;
  const projected = Math.round(crrNum * 20);
  const ballsRemaining = Math.max(0, 120 - match.score.legalBalls);
  const runsNeeded =
    match.score.target !== null && match.score.target !== undefined
      ? Math.max(0, match.score.target - match.score.runs)
      : null;
  const reqRate =
    runsNeeded !== null && ballsRemaining > 0
      ? ((runsNeeded * 6) / ballsRemaining).toFixed(2)
      : null;

  return (
    <section className="hero-banner" aria-label="Match Centre Hero">
      {!imgFailed && (
        <img
          src="/images/stadium-hero.jpg"
          alt="Floodlit cricket stadium at night during a T20 match"
          className="hero-stadium-img"
          onError={() => setImgFailed(true)}
        />
      )}

      <div className="hero-scrim" aria-hidden="true" />

      <motion.div
        className="hero-broadcast-inner"
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3, ease: 'easeOut' }}
      >
        {/* Top Meta Bar */}
        <div className="hero-top-meta">
          <div className="hero-eyebrow-row" style={{ marginBottom: 0 }}>
            <span className="hero-live-badge">
              <span className="hero-live-dot" />
              LIVE
            </span>
            <span className="hero-meta-text">
              T20 · Simulated Demo · Innings {match.currentInnings}
            </span>
          </div>
          <span className="hero-venue-tag">
            <MapPinIcon className="icon-sm" />
            {match.conditions.venue}
          </span>
        </div>

        {/* Centered Matchup Row */}
        <div className="hero-matchup-center">
          <div className="hero-side hero-side-left">
            <TeamBadge team={match.teamA} size="lg" />
            <div className="hero-side-text">
              <span className="hero-team-label">{match.teamA}</span>
              {isTeamABatting ? (
                <div className="hero-score-big">
                  <NumberFlow value={match.score.runs} />/<NumberFlow value={match.score.wickets} />
                  <span className="hero-overs-inline">({match.score.oversDisplay})</span>
                </div>
              ) : (
                <div className="hero-status-muted">
                  {match.score.target ? `${match.score.target - 1} runs` : 'Bowling'}
                </div>
              )}
            </div>
          </div>

          <span className="hero-vs-center">VS</span>

          <div className="hero-side hero-side-right">
            <div className="hero-side-text hero-side-text-right">
              <span className="hero-team-label">{match.teamB}</span>
              {!isTeamABatting ? (
                <div className="hero-score-big">
                  <NumberFlow value={match.score.runs} />/<NumberFlow value={match.score.wickets} />
                  <span className="hero-overs-inline">({match.score.oversDisplay})</span>
                </div>
              ) : (
                <div className="hero-status-muted">Yet to bat</div>
              )}
            </div>
            <TeamBadge team={match.teamB} size="lg" />
          </div>
        </div>

        {/* Centered CRR / Projected / Chase line */}
        <div className="hero-center-rates">
          <span>
            CRR <strong>{match.score.runRate}</strong>
          </span>
          {runsNeeded !== null ? (
            <>
              <span className="hero-rate-sep" aria-hidden="true">|</span>
              <span>
                RRR <strong>{reqRate ?? '—'}</strong>
              </span>
              <span className="hero-rate-sep" aria-hidden="true">|</span>
              <span>
                <strong>{runsNeeded}</strong> off <strong>{ballsRemaining}</strong>
              </span>
            </>
          ) : (
            <>
              <span className="hero-rate-sep" aria-hidden="true">|</span>
              <span>
                Projected <strong>{projected}</strong>
              </span>
            </>
          )}
        </div>
      </motion.div>

      {/* Clean Bottom Action Bar */}
      <div className="hero-bottom-bar">
        <div className="hero-actions">
          <motion.button
            type="button"
            className="hero-cta-primary"
            whileTap={{ scale: 0.97 }}
            onClick={onJumpToCommentary}
          >
            Live Commentary
          </motion.button>
          <motion.button
            type="button"
            className="hero-cta-secondary"
            whileTap={{ scale: 0.97 }}
            onClick={onJumpToAsk}
          >
            Ask Match AI ↓
          </motion.button>
        </div>
        <span className="hero-seq-pill">
          Seq #<NumberFlow value={match.lastSeq} />
        </span>
      </div>
    </section>
  );
}
