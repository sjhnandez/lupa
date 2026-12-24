import type { SVGProps } from 'react';

type Props = SVGProps<SVGSVGElement> & {
  /** The color of the bars, for a picture, which has no style sheet to take the accent from. */
  bars?: string;
};

/** The Lupa mark: a lens with three rising bars inside and a handle at 45° (plan 7.14). */
export function Logo({ bars, ...props }: Props) {
  const bar = bars === undefined ? { className: 'fill-accent' } : { fill: bars };
  return (
    <svg viewBox="0 0 32 32" fill="none" aria-hidden="true" focusable="false" {...props}>
      <circle cx="13.5" cy="13.5" r="9.5" stroke="currentColor" strokeWidth="2.5" />
      <rect x="8.6" y="14.2" width="2.6" height="4.3" rx="0.7" {...bar} />
      <rect x="12.2" y="11.6" width="2.6" height="6.9" rx="0.7" {...bar} />
      <rect x="15.8" y="9" width="2.6" height="9.5" rx="0.7" {...bar} />
      <path d="M20.6 20.6 28 28" stroke="currentColor" strokeWidth="3.6" strokeLinecap="round" />
    </svg>
  );
}
