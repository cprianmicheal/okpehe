import type { ReactElement } from 'react';
import { findCountryByNameOrCode } from '../shared/countries';

interface CountryFlagProps {
  country: string;
  size?: 'sm' | 'md' | 'lg';
}

const FLAG_SVG: Record<string, () => ReactElement> = {
  US: () => (
    <svg viewBox="0 0 24 16" className="w-full h-full">
      <rect width="24" height="16" fill="#B22234" />
      <path d="M0 2.3h24M0 4.9h24M0 7.5h24M0 10.1h24M0 12.7h24M0 15.1h24" stroke="#FFF" strokeWidth="1.2" />
      <rect width="10.5" height="8.6" fill="#3C3B6E" />
      <circle cx="2.5" cy="2.3" r="0.6" fill="#FFF" />
      <circle cx="5.2" cy="2.3" r="0.6" fill="#FFF" />
      <circle cx="7.9" cy="2.3" r="0.6" fill="#FFF" />
      <circle cx="3.8" cy="4.3" r="0.6" fill="#FFF" />
      <circle cx="6.5" cy="4.3" r="0.6" fill="#FFF" />
      <circle cx="2.5" cy="6.3" r="0.6" fill="#FFF" />
      <circle cx="5.2" cy="6.3" r="0.6" fill="#FFF" />
      <circle cx="7.9" cy="6.3" r="0.6" fill="#FFF" />
    </svg>
  ),
  GB: () => (
    <svg viewBox="0 0 24 16" className="w-full h-full">
      <rect width="24" height="16" fill="#012169" />
      <path d="M0 0L24 16M24 0L0 16" stroke="#FFF" strokeWidth="3.2" />
      <path d="M0 0L24 16M24 0L0 16" stroke="#C8102E" strokeWidth="1.4" />
      <path d="M12 0v16M0 8h24" stroke="#FFF" strokeWidth="4.4" />
      <path d="M12 0v16M0 8h24" stroke="#C8102E" strokeWidth="2.4" />
    </svg>
  ),
  NG: () => (
    <svg viewBox="0 0 24 16" className="w-full h-full">
      <rect width="8" height="16" fill="#008751" />
      <rect x="8" width="8" height="16" fill="#FFF" />
      <rect x="16" width="8" height="16" fill="#008751" />
    </svg>
  ),
  CA: () => (
    <svg viewBox="0 0 24 16" className="w-full h-full">
      <rect width="6" height="16" fill="#D80621" />
      <rect x="6" width="12" height="16" fill="#FFF" />
      <rect x="18" width="6" height="16" fill="#D80621" />
      <path d="M12 3.5l1.1 2.7 2-.4-.7 1.7 1.6.9-1.9.8.2 1.8h-1.8v1.6h-1v-1.6H9.7l.2-1.8-1.9-.8 1.6-.9-.7-1.7 2 .4z" fill="#D80621" />
    </svg>
  ),
  GH: () => (
    <svg viewBox="0 0 24 16" className="w-full h-full">
      <rect width="24" height="5.33" fill="#CF0921" />
      <rect y="5.33" width="24" height="5.34" fill="#FCD116" />
      <rect y="10.67" width="24" height="5.33" fill="#006B3F" />
      <polygon points="12,5.6 12.7,7.6 14.8,7.6 13.1,8.8 13.7,10.7 12,9.5 10.3,10.7 10.9,8.8 9.2,7.6 11.3,7.6" fill="#000" />
    </svg>
  ),
  ZA: () => (
    <svg viewBox="0 0 24 16" className="w-full h-full">
      <rect width="24" height="8" fill="#E03C31" />
      <rect y="8" width="24" height="8" fill="#001489" />
      <path d="M0 0l10 8-10 8V0z" fill="#000" />
      <path d="M0 1.6L8 8 0 14.4" stroke="#FFB81C" strokeWidth="1.5" fill="none" />
      <path d="M0 0l10.8 8H24M0 16l10.8-8" stroke="#FFF" strokeWidth="4.2" fill="none" />
      <path d="M0 0l10.8 8H24M0 16l10.8-8" stroke="#007749" strokeWidth="2.6" fill="none" />
    </svg>
  ),
  AU: () => (
    <svg viewBox="0 0 24 16" className="w-full h-full">
      <rect width="24" height="16" fill="#00008B" />
      <rect width="11" height="8" fill="#012169" />
      <path d="M0 0l11 8M11 0L0 8" stroke="#FFF" strokeWidth="1.5" />
      <path d="M5.5 0v8M0 4h11" stroke="#FFF" strokeWidth="2.4" />
      <path d="M5.5 0v8M0 4h11" stroke="#C8102E" strokeWidth="1.2" />
      <circle cx="17.5" cy="5" r="0.9" fill="#FFF" />
      <circle cx="19.8" cy="8.5" r="0.9" fill="#FFF" />
      <circle cx="16.2" cy="11.8" r="1" fill="#FFF" />
      <circle cx="5.5" cy="12" r="1.2" fill="#FFF" />
    </svg>
  ),
  FR: () => (
    <svg viewBox="0 0 24 16" className="w-full h-full">
      <rect width="8" height="16" fill="#002395" />
      <rect x="8" width="8" height="16" fill="#FFF" />
      <rect x="16" width="8" height="16" fill="#ED2939" />
    </svg>
  ),
  DE: () => (
    <svg viewBox="0 0 24 16" className="w-full h-full">
      <rect width="24" height="5.33" fill="#000" />
      <rect y="5.33" width="24" height="5.34" fill="#DD0000" />
      <rect y="10.67" width="24" height="5.33" fill="#FFCE00" />
    </svg>
  ),
  IN: () => (
    <svg viewBox="0 0 24 16" className="w-full h-full">
      <rect width="24" height="5.33" fill="#FF9933" />
      <rect y="5.33" width="24" height="5.34" fill="#FFF" />
      <rect y="10.67" width="24" height="5.33" fill="#138808" />
      <circle cx="12" cy="8" r="1.8" fill="none" stroke="#000080" strokeWidth="0.7" />
    </svg>
  ),
  KE: () => (
    <svg viewBox="0 0 24 16" className="w-full h-full">
      <rect width="24" height="4.8" fill="#000" />
      <rect y="4.8" width="24" height="1.1" fill="#FFF" />
      <rect y="5.9" width="24" height="4.2" fill="#BB0000" />
      <rect y="10.1" width="24" height="1.1" fill="#FFF" />
      <rect y="11.2" width="24" height="4.8" fill="#006600" />
      <ellipse cx="12" cy="8" rx="1.8" ry="3.2" fill="#BB0000" stroke="#FFF" strokeWidth="0.6" />
    </svg>
  ),
  AE: () => (
    <svg viewBox="0 0 24 16" className="w-full h-full">
      <rect x="6" width="18" height="5.33" fill="#00732F" />
      <rect x="6" y="5.33" width="18" height="5.34" fill="#FFF" />
      <rect x="6" y="10.67" width="18" height="5.33" fill="#000" />
      <rect width="6" height="16" fill="#FF0000" />
    </svg>
  ),
  BR: () => (
    <svg viewBox="0 0 24 16" className="w-full h-full">
      <rect width="24" height="16" fill="#009C3B" />
      <polygon points="12,2 21,8 12,14 3,8" fill="#FFDF00" />
      <circle cx="12" cy="8" r="3" fill="#002776" />
    </svg>
  ),
  JP: () => (
    <svg viewBox="0 0 24 16" className="w-full h-full">
      <rect width="24" height="16" fill="#FFF" />
      <circle cx="12" cy="8" r="4" fill="#BC002D" />
    </svg>
  ),
  CN: () => (
    <svg viewBox="0 0 24 16" className="w-full h-full">
      <rect width="24" height="16" fill="#DE2910" />
      <polygon points="5,3.2 5.6,5 7.4,5 6,6 6.5,7.8 5,6.7 3.5,7.8 4,6 2.6,5 4.4,5" fill="#FFDE00" />
    </svg>
  ),
  SA: () => (
    <svg viewBox="0 0 24 16" className="w-full h-full">
      <rect width="24" height="16" fill="#006C35" />
      <path d="M6 10.5h12" stroke="#FFF" strokeWidth="1.2" strokeLinecap="round" />
      <path d="M7 6.5h10" stroke="#FFF" strokeWidth="1" strokeDasharray="2 1" />
    </svg>
  ),
};

export function CountryFlag({ country, size = 'md' }: CountryFlagProps) {
  const match = findCountryByNameOrCode(country);
  const RenderSvg = FLAG_SVG[match.code];
  const dims =
    size === 'sm' ? 'w-5 h-3.5' : size === 'lg' ? 'w-7 h-5' : 'w-6 h-4';

  if (RenderSvg) {
    return (
      <span
        className={`inline-block ${dims} rounded-[3px] overflow-hidden border border-black/15 dark:border-white/15 shrink-0 align-middle`}
        title={match.name}
        aria-hidden="true"
      >
        <RenderSvg />
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-center justify-center ${dims} rounded-[3px] bg-neutral-200 dark:bg-[#1E1E1E] border border-black/10 dark:border-white/15 text-[11px] leading-none shrink-0`}
      title={match.name}
    >
      {match.flag}
    </span>
  );
}
