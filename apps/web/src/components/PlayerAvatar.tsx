import { useState } from 'react';

const PORTRAIT_FILES = [
  '/images/players/player-1.jpg',
  '/images/players/player-2.jpg',
  '/images/players/player-3.jpg',
  '/images/players/player-4.jpg'
];

function hashName(name: string): number {
  let h = 0;
  for (let i = 0; i < name.length; i += 1) {
    h = (h * 31 + name.charCodeAt(i)) >>> 0;
  }
  return h;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

interface PlayerAvatarProps {
  name: string;
  imageUrl?: string;
  size?: 'sm' | 'md';
}

export function PlayerAvatar({ name, imageUrl, size = 'md' }: PlayerAvatarProps) {
  const [failed, setFailed] = useState(false);
  const resolvedSrc = imageUrl ?? PORTRAIT_FILES[hashName(name) % PORTRAIT_FILES.length];

  if (failed) {
    return (
      <span className={`player-avatar player-avatar-${size} player-avatar-fallback`} aria-hidden="true">
        {getInitials(name)}
      </span>
    );
  }

  return (
    <img
      src={resolvedSrc}
      alt={name}
      className={`player-avatar player-avatar-${size}`}
      loading="lazy"
      onError={() => setFailed(true)}
    />
  );
}
