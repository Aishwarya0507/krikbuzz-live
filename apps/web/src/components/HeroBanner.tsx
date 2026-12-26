import { useState } from 'react';
import NumberFlow from '@number-flow/react';
import { motion } from 'framer-motion';
import type { MatchViewInfo } from '../lib/streamReducer.js';
import { TeamBadge } from './TeamBadge.js';

interface HeroBannerProps {
  match: MatchViewInfo;
  onJumpToCommentary: () => void;
  onJumpToAsk: () => void;
}

export function HeroBanner({ match, onJumpToCommentary, onJumpToAsk }: HeroBannerProps) {
  const [imgFailed, setImgFailed] = useState(false);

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
        className="hero-content"
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35, ease: 'easeOut' }}
      >
        <div className="hero-eyebrow-row">
          <span className="hero-live-badge">
            <span className="hero-live-dot" />
            LIVE MATCH CENTRE
          </span>
          <span className="hero-demo-pill">Simulated Demo</span>
        </div>

        <h1 className="hero-title hero-matchup-flags">
          <span className="hero-team-inline">
            <TeamBadge team={match.teamA} size="md" />
            {match.teamA}
          </span>
          <span className="hero-vs-inline">vs</span>
          <span className="hero-team-inline">
            <TeamBadge team={match.teamB} size="md" />
            {match.teamB}
          </span>
        </h1>
        <p className="hero-subtitle">
          {match.conditions.venue} · {match.conditions.pitch} · {match.conditions.weather}
        </p>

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
      </motion.div>

      <div className="hero-stats-strip">
        <div className="hero-stat-item">
          <strong className="hero-stat-num">
            <NumberFlow value={match.score.runs} />/<NumberFlow value={match.score.wickets} />
          </strong>
          <span className="hero-stat-label">
            {match.battingTeam} ({match.score.oversDisplay} ov)
          </span>
        </div>
        <div className="hero-stat-item">
          <strong className="hero-stat-num">{match.score.runRate}</strong>
          <span className="hero-stat-label">Current Run Rate</span>
        </div>
        <div className="hero-stat-item">
          <strong className="hero-stat-num">Innings {match.currentInnings}</strong>
          <span className="hero-stat-label">
            {match.status === 'live' ? 'Live In Progress' : match.status.replace('_', ' ')}
          </span>
        </div>
        <div className="hero-stat-item">
          <strong className="hero-stat-num">
            #<NumberFlow value={match.lastSeq} />
          </strong>
          <span className="hero-stat-label">Verified Delivery Seq</span>
        </div>
      </div>
    </section>
  );
}
