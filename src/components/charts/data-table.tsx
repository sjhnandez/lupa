import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';

/** One row: its name first, then a cell for each other column. */
export type Row = { key: string; cells: ReactNode[] };

/** A dash for the eyes. Many screen readers skip it, so they get the words. */
export function NoValue() {
  const t = useTranslations('Charts');
  return (
    <>
      <span aria-hidden="true">–</span>
      <span className="sr-only">{t('noData')}</span>
    </>
  );
}

/** A table of values with the names on the left, for a chart's values or on its own. */
export function DataTable({
  caption,
  columns,
  rows,
  className = '',
}: {
  /** For screen readers, and so unlike any other on the page. What it says must be visible elsewhere too. */
  caption: string;
  columns: string[];
  rows: Row[];
  className?: string;
}) {
  return (
    // Wide tables scroll inside their own box, which the keyboard can reach.
    <div
      className={`overflow-auto ${className}`}
      role="group"
      aria-label={caption}
      // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
      tabIndex={0}
    >
      <table className="w-full text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead className="text-ink-secondary">
          <tr className="border-b border-control">
            {columns.map((column, i) => (
              <th
                key={column}
                scope="col"
                className={`py-2 font-medium ${i === 0 ? 'pe-4 text-start' : 'ps-4 text-end'}`}
              >
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="tabular-nums">
          {rows.map(({ key, cells: [first, ...others] }) => (
            <tr key={key} className="border-b border-hairline">
              <th scope="row" className="py-2 pe-4 text-start font-normal">
                {first}
              </th>
              {others.map((cell, i) => (
                <td key={columns[i + 1]} className="py-2 ps-4 text-end whitespace-nowrap">
                  {cell === '–' ? <NoValue /> : cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
