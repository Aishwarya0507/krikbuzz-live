interface TeamBadgeProps {
  team: string;
  size?: 'sm' | 'md' | 'lg';
}

function getTeamAbbr(team: string): string {
  const words = team.trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) return `${words[0][0]}${words[1][0]}`.toUpperCase();
  return team.slice(0, 3).toUpperCase();
}

export function TeamBadge({ team, size = 'md' }: TeamBadgeProps) {
  const lower = team.trim().toLowerCase();
  const cls = `team-flag-badge team-flag-${size}`;

  if (lower.includes('india')) {
    return (
      <svg className={cls} viewBox="0 0 36 24" aria-label={`${team} flag`}>
        <rect width="36" height="8" y="0" fill="#FF9933" />
        <rect width="36" height="8" y="8" fill="#FFFFFF" />
        <rect width="36" height="8" y="16" fill="#138808" />
        <circle cx="18" cy="12" r="3.1" fill="none" stroke="#000080" strokeWidth="0.9" />
        <circle cx="18" cy="12" r="0.8" fill="#000080" />
      </svg>
    );
  }

  if (lower.includes('pakistan')) {
    return (
      <svg className={cls} viewBox="0 0 36 24" aria-label={`${team} flag`}>
        <rect width="9" height="24" x="0" y="0" fill="#FFFFFF" />
        <rect width="27" height="24" x="9" y="0" fill="#01411C" />
        <circle cx="22.5" cy="12" r="5.5" fill="#FFFFFF" />
        <circle cx="24.2" cy="10.8" r="4.5" fill="#01411C" />
        <polygon
          points="25.5,8.2 26.2,10.2 28.3,10.2 26.6,11.4 27.2,13.4 25.5,12.2 23.8,13.4 24.4,11.4 22.7,10.2 24.8,10.2"
          fill="#FFFFFF"
        />
      </svg>
    );
  }

  return (
    <span className={`team-crest team-crest-${size}`} aria-hidden="true">
      {getTeamAbbr(team)}
    </span>
  );
}
