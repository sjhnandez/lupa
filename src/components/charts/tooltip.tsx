import type { CSSProperties } from 'react';

export type TooltipContent = {
  value: string;
  label: string;
  details: string[];
  /** The parts of the value, for a chart of several series, each with the class of its line in the key. */
  series?: { name: string; value: string; line: string }[];
};

/**
 * What a mark stands for: the value first, then what it is. Hidden from screen readers, which get the
 * same from the mark's name, and never the only place for a value: the table has them all. It opens
 * below its mark, where it covers no control. Escape closes it, before it stops an explanation.
 */
export function Tooltip({
  value,
  label,
  details,
  series = [],
  className = '',
  style,
}: TooltipContent & {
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
      {series.map(({ name, value: part, line }) => (
        <p key={name} className="flex items-center gap-2">
          <span className={`w-3 border-t-2 ${line}`} />
          <span className="font-semibold">{part}</span> {name}
        </p>
      ))}
      {details.map((detail) => (
        <p key={detail} className="text-ink-secondary">
          {detail}
        </p>
      ))}
    </div>
  );
}
