import type { SVGProps } from 'react';

type IconProps = SVGProps<SVGSVGElement>;

export function BrandCrestIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 28 28" fill="none" aria-hidden="true" {...props}>
      <rect width="28" height="28" rx="8" fill="#087F8C" />
      <circle cx="14" cy="14" r="7.5" stroke="#FFFFFF" strokeWidth="1.8" />
      <path d="M9.5 9.5L18.5 18.5M11.5 7.8L20.2 16.5" stroke="#FCD34D" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

export function SlidersIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true" {...props}>
      <path d="M3 5h14M3 10h14M3 15h14" />
      <circle cx="7" cy="5" r="1.8" fill="#FFFFFF" />
      <circle cx="13" cy="10" r="1.8" fill="#FFFFFF" />
      <circle cx="8" cy="15" r="1.8" fill="#FFFFFF" />
    </svg>
  );
}

export function BellIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
      <path d="M15 7a5 5 0 0 0-10 0c0 4.5-2 6-2 6h14s-2-1.5-2-6Z" />
      <path d="M8.5 16a1.7 1.7 0 0 0 3 0" />
    </svg>
  );
}

export function UserIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
      <circle cx="10" cy="6.5" r="3" />
      <path d="M4 16.5c.8-2.8 3.2-4 6-4s5.2 1.2 6 4" />
    </svg>
  );
}

export function MapPinIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
      <path d="M10 17s5.5-4.4 5.5-8.5a5.5 5.5 0 1 0-11 0C4.5 12.6 10 17 10 17Z" />
      <circle cx="10" cy="8.5" r="1.8" />
    </svg>
  );
}
