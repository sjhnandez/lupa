import type { CSSProperties } from 'react';

/**
 * What a mark stands for: the value first, then what it is. Hidden from screen readers, which get the
 * same from the mark's name, and never the only place for a value: the table has them all. It opens
 * below its mark, where it covers no control. Escape closes it, before it stops an explanation.
 */
export function Tooltip({
  value,
  label,
  details,
  className = '',
  style,
}: {
  value: string;
  label: string;
  details: string[];
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <div
      aria-hidden="true"
      data-escape-closes
      style={style}
      className={`w-max max-w-60 rounded-md border border-control bg-card px-3 py-2 text-sm text-ink shadow-lg ${className}`}
    >
      <p className="font-semibold">{value}</p>
      <p>{label}</p>
      {details.map((detail) => (
        <p key={detail} className="text-ink-secondary">
          {detail}
        </p>
      ))}
    </div>
  );
}
