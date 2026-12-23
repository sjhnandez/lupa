import { act, fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import type { Locale } from '@/core/format';
import type { ViewResult } from '@/core/result';
import type { QuerySpec, View } from '@/core/spec';
import { DATASETS } from '@/data/catalog/datasets';
import type { DatasetId } from '@/data/catalog/types';

import { queryAnswer } from '../../../test/helpers/answers';
import { renderWithIntl } from '../../../test/render';

import { BreakdownBars } from './breakdown-bars';
import { CompareTiles, Dumbbells } from './comparison';
import { BreakdownTable, CompareTable, TrendTable } from './tables';
import { Trend } from './trend';

const TODAY = '2026-11-18';
const thisMonth = { type: 'relative', unit: 'month', offset: 0, toDate: true } as const;
const lastMonth = { type: 'relative', unit: 'month', offset: -1 } as const;
const thisYear = { type: 'relative', unit: 'year', offset: 0, toDate: true } as const;
const spending = { period: thisMonth, direction: 'out' } as const;

function viewOf<K extends ViewResult['kind']>(
  view: Extract<View, { kind: K }>,
  filters: QuerySpec['filters'] = spending,
  [datasetId, locale]: [DatasetId, Locale] = ['us', 'en'],
): Extract<ViewResult, { kind: K }> {
  const { result } = queryAnswer(datasetId, TODAY, locale, { v: 1, filters, view });
  return result.view as Extract<ViewResult, { kind: K }>;
}

const us = DATASETS.us;
const marks = () => screen.getAllByRole('img');
const names = () => marks().map((mark) => mark.getAttribute('aria-label'));
const tabStops = () => marks().filter((mark) => mark.tabIndex === 0);
const tooltip = () => document.querySelector('.shadow-lg');
/** A non-breaking space is as good as a space here. */
const plain = (text: string | null | undefined) => text?.replace(/\s/g, ' ');

const byCategory = { kind: 'breakdown', metric: 'sum', by: 'parent_category' } as const;

describe('the marks of a chart', () => {
  const view = viewOf(byCategory);
  const { items } = view;
  const show = () => renderWithIntl(<BreakdownBars view={view} dataset={us} />);

  it('are one tab stop, and the keys move between them', async () => {
    show();
    const user = userEvent.setup();
    await user.tab();
    expect(marks()[0]).toHaveFocus();
    await user.keyboard('{ArrowDown}{ArrowRight}');
    expect(marks()[2]).toHaveFocus();
    expect(tabStops()).toEqual([marks()[2]]);
    await user.keyboard('{ArrowUp}{ArrowLeft}{ArrowLeft}');
    expect(marks()[0]).toHaveFocus();
    await user.keyboard('{End}{ArrowDown}');
    expect(marks()[items.length - 1]).toHaveFocus();
    await user.keyboard('{Home}');
    expect(marks()[0]).toHaveFocus();
    // Out of the chart, and back to the mark that was left.
    await user.keyboard('{ArrowDown}');
    await user.tab();
    expect(document.body).toHaveFocus();
    expect(tooltip()).toBeNull();
    await user.tab();
    expect(marks()[1]).toHaveFocus();
  });

  it("leave the browser's own shortcuts alone", async () => {
    show();
    const user = userEvent.setup();
    await user.tab();
    await user.keyboard('{ArrowDown}');
    for (const key of ['altKey', 'ctrlKey', 'metaKey', 'shiftKey']) {
      // False when something prevented it.
      expect(
        fireEvent.keyDown(marks()[1] ?? document.body, { key: 'ArrowLeft', [key]: true }),
      ).toBe(true);
    }
    expect(marks()[1]).toHaveFocus();
  });

  it('show the same tooltip to the keyboard and the pointer, until Escape', async () => {
    show();
    const user = userEvent.setup();
    await user.tab();
    const focused = tooltip()?.textContent;
    expect(focused).toContain(items[0]?.label);
    await user.keyboard('{Escape}');
    expect(tooltip()).toBeNull();

    const [first] = marks();
    if (!first) throw new Error('no marks');
    await user.hover(first);
    expect(tooltip()?.textContent).toBe(focused);
    await user.keyboard('{Escape}');
    expect(tooltip()).toBeNull();
  });

  // React makes enter and leave out of over and out. jsdom has no pointer events with a type.
  const pointer = (
    by: 'mouse' | 'touch',
    type: string,
    target: Element,
    to: Element | null = document.body,
  ) => {
    const event = new MouseEvent(type, { bubbles: true, relatedTarget: to });
    Object.defineProperty(event, 'pointerType', { value: by });
    fireEvent(target, event);
  };

  it('keep the tooltip while the mouse is on it', () => {
    show();
    const [, second] = marks();
    if (!second) throw new Error('no marks');
    pointer('mouse', 'pointerover', second);
    const shown = tooltip();
    if (!shown) throw new Error('no tooltip');
    pointer('mouse', 'pointerout', second, shown);
    expect(tooltip()).toBe(shown);
    pointer('mouse', 'pointerout', shown);
    expect(tooltip()).toBeNull();
  });

  it('keep the tooltip after a finger lifts, until it touches something else', () => {
    show();
    const [, second] = marks();
    if (!second) throw new Error('no marks');
    pointer('touch', 'pointerover', second);
    expect(tooltip()).toHaveTextContent(items[1]?.label ?? '');
    pointer('touch', 'pointerout', second);
    expect(tooltip()).not.toBeNull();
    pointer('touch', 'pointerdown', second);
    expect(tooltip()).not.toBeNull();
    pointer('touch', 'pointerdown', document.body);
    expect(tooltip()).toBeNull();
  });
});

describe('BreakdownBars', () => {
  it('says the value and how many transactions, and draws each bar to scale', () => {
    const view = viewOf(byCategory);
    renderWithIntl(<BreakdownBars view={view} dataset={us} />);
    expect(names()[0]).toMatch(/^Housing: \$[\d,]+\.\d\d, \d+ transactions\.$/);
    const largest = view.items[0]?.value ?? 0;
    marks().forEach((mark, i) => {
      const bar = mark.querySelector<HTMLElement>('[style]');
      // jsdom works "calc((100% - 8rem) * 0.25)" out to "calc(25% - 2rem)".
      const percent = Number(/([\d.]+)%/.exec(bar?.style.width ?? '')?.[1]);
      expect(percent).toBeCloseTo(((view.items[i]?.value ?? 0) / largest) * 100, 2);
    });
  });

  it('puts the groups past the limit in a gray row with how many they are', () => {
    const view = viewOf({ kind: 'breakdown', metric: 'sum', by: 'merchant', limit: 3 });
    renderWithIntl(<BreakdownBars view={view} dataset={us} />);
    expect(marks()).toHaveLength(4);
    expect(names()[3]).toContain(`Other (${String(view.other?.groups)}): `);
    expect(marks()[3]?.querySelector('.bg-muted')).not.toBeNull();
    expect(marks()[0]?.querySelector('.bg-muted')).toBeNull();
  });

  it('does not say a number of transactions twice, and gives averages no share', async () => {
    const count = viewOf({ kind: 'breakdown', metric: 'count', by: 'merchant', limit: 3 });
    const { unmount } = renderWithIntl(<BreakdownBars view={count} dataset={us} />);
    expect(names()[0]).toMatch(/^[^:]+: \d+ transactions\.$/);
    unmount();

    const average = viewOf({ kind: 'breakdown', metric: 'avg', by: 'merchant', limit: 3 });
    renderWithIntl(<BreakdownBars view={average} dataset={us} />);
    await userEvent.tab();
    expect(tooltip()).not.toHaveTextContent('of the total');
  });
});

describe('Trend', () => {
  const months = viewOf(
    { kind: 'trend', metric: 'sum', bucket: 'month' },
    { period: thisYear, direction: 'out' },
  );
  const days = viewOf({ kind: 'trend', metric: 'sum', bucket: 'day' }, { direction: 'out' });

  it('starts at the newest mark, and keeps only its neighbours in the page', async () => {
    renderWithIntl(<Trend view={days} dataset={us} />);
    expect(days.buckets.length).toBeGreaterThan(500);
    expect(marks()).toHaveLength(2);
    expect(screen.getByRole('group')).toHaveAccessibleName(/“Show as table” has all of them\.$/);
    const user = userEvent.setup();
    await user.tab();
    expect(document.activeElement).toHaveAccessibleName(
      new RegExp(`^${String(days.buckets.at(-1)?.label)}: `),
    );
    await user.keyboard('{ArrowLeft}{ArrowLeft}{ArrowLeft}');
    expect(document.activeElement).toHaveAccessibleName(
      new RegExp(`^${String(days.buckets.at(-4)?.label)}: `),
    );
    expect(marks()).toHaveLength(3);
    await user.keyboard('{Home}');
    expect(document.activeElement).toHaveAccessibleName(
      new RegExp(`^${String(days.buckets[0]?.label)}: `),
    );
  });

  it('has every mark in the page when they are few, to be read one after another', () => {
    renderWithIntl(<Trend view={months} dataset={us} />);
    expect(names()).toHaveLength(months.buckets.length);
    expect(names()[0]).toMatch(/^January: /);
    expect(screen.getByRole('group')).toHaveAccessibleName(
      'Columns. Use the arrow keys to move between them.',
    );
    // One stop for the keyboard all the same.
    expect(marks().filter((mark) => mark.tabIndex === 0)).toHaveLength(1);
  });

  it('names the average beside a dashed line, and says which month is not over', async () => {
    renderWithIntl(<Trend view={months} dataset={us} />);
    const average = screen.getByText(/^Average \$[\d,.]+$/);
    expect(average.closest('[aria-hidden="true"]')).toBeNull();
    expect(names().at(-1)).toMatch(/^November \(not the whole period\): /);
    expect(document.querySelector('svg line')).toHaveAttribute('stroke-dasharray');
    await userEvent.tab();
    expect(tooltip()?.textContent).toMatch(
      /^\$[\d,.]+November\d+ transactionsnot the whole period/,
    );
    await userEvent.keyboard('{ArrowLeft}');
    expect(tooltip()).not.toHaveTextContent('not the whole period');
  });

  it('has a gap for the average only in the columns that rise clearly past it', () => {
    const [bucket] = months.buckets;
    if (!bucket) throw new Error('no months');
    const gaps = (values: number[], average: number) => {
      const buckets = values.map((value, i) => ({ ...bucket, start: String(i), value }));
      const { container, unmount } = renderWithIntl(
        <Trend view={{ ...months, average, buckets }} dataset={us} />,
      );
      const columns = [...container.querySelectorAll('.bg-accent')].map((bar) => bar.parentElement);
      const found = columns.map((column) => column?.querySelector('[data-gap]') != null);
      unmount();
      return found;
    };
    // The scale ends at 10,000: one far past the average, one just past it, one under it.
    expect(gaps([10_000, 5_100, 2_000], 5_000)).toEqual([true, false, false]);
    // An average close to zero would hide the axis.
    expect(gaps([10_000, 5_000, 0], 100)).toEqual([false, false, false]);
  });

  it('follows the pointer to the nearest mark', () => {
    renderWithIntl(<Trend view={months} dataset={us} />);
    const plot = screen.getByRole('group');
    plot.getBoundingClientRect = () => ({ left: 100, width: 1100 }) as DOMRect;
    const moveTo = (clientX: number, type = 'pointermove') => {
      fireEvent(plot, new MouseEvent(type, { bubbles: true, clientX }));
    };
    moveTo(100);
    expect(tooltip()).toHaveTextContent('January');
    moveTo(100 + 250);
    expect(tooltip()).toHaveTextContent('March');
    moveTo(5000);
    expect(tooltip()).toHaveTextContent('November');
    // A tap presses without moving.
    moveTo(100 + 350, 'pointerdown');
    expect(tooltip()).toHaveTextContent('April');
  });

  it('labels the weeks on its axis by the day they start', () => {
    const weeks = viewOf({ kind: 'trend', metric: 'count', bucket: 'week' });
    renderWithIntl(<Trend view={weeks} dataset={us} />);
    expect(screen.getByText('Nov 1')).toBeInTheDocument();
    expect(plain(names().at(-1))).toMatch(
      /^Nov 15 – 21 \(not the whole period\): \d+ transactions\.$/,
    );
  });

  it('has round numbers on its axis, in pesos too', () => {
    const view = viewOf(
      { kind: 'trend', metric: 'sum', bucket: 'month' },
      { period: thisYear, direction: 'out' },
      ['co', 'es'],
    );
    renderWithIntl(<Trend view={view} dataset={DATASETS.co} />, { locale: 'es' });
    const axis = [...document.querySelectorAll('.end-0.translate-y-1\\/2')].map((tick) =>
      plain(tick.textContent),
    );
    expect(axis).toEqual(['$0', '$5 M', '$10 M', '$15 M']);
  });

  it('leaves a gap where an average has nothing to average', () => {
    const view: typeof days = {
      ...days,
      buckets: days.buckets.slice(0, 5).map((bucket, i) => ({
        ...bucket,
        count: i === 2 ? 0 : 1,
        value: i === 2 ? null : 1000 * (i + 1),
      })),
    };
    renderWithIntl(<Trend view={view} dataset={us} />);
    const line = document.querySelector('path[stroke]')?.getAttribute('d') ?? '';
    expect(line.match(/M/g)).toHaveLength(2);
    act(() => {
      marks().at(-1)?.focus();
    });
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'ArrowLeft' });
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'ArrowLeft' });
    expect(document.activeElement).toHaveAccessibleName(/: no transactions\.$/);
  });
});

describe('a comparison', () => {
  const compare = { kind: 'compare', metric: 'sum', with: lastMonth } as const;

  it('has a tile per period, with the change in words and an arrow', () => {
    const view = viewOf(compare);
    renderWithIntl(<CompareTiles view={view} dataset={us} tone="out" />);
    expect(screen.getAllByRole('term').map((term) => plain(term.textContent))).toEqual([
      'Nov 1 – 17, 2026',
      'Oct 1 – 17, 2026',
    ]);
    const less = (view.change?.absolute ?? 0) < 0;
    const words = screen.getByText(
      less ? /^\$[\d,.]+ less \(\d+%\)$/ : /^\$[\d,.]+ more \(\d+%\)$/,
    );
    expect(words.querySelector('svg')).toHaveClass(less ? 'text-success' : 'text-critical');
    expect(screen.getByText(/^One of the periods is still going/)).toBeInTheDocument();
  });

  it('is good or bad news depending on which way the money goes', () => {
    const view = { ...viewOf(compare), change: { absolute: 500, relative: 0.1 } };
    const arrowFor = (tone: 'out' | 'in' | 'neutral') => {
      const { container, unmount } = renderWithIntl(
        <CompareTiles view={view} dataset={us} tone={tone} />,
      );
      const classes = container.querySelector('svg')?.getAttribute('class');
      unmount();
      return classes;
    };
    expect(arrowFor('out')).toContain('text-critical');
    expect(arrowFor('in')).toContain('text-success');
    expect(arrowFor('neutral')).toContain('text-ink-secondary');
  });

  it('has no arrow without a change, and no percentage of nothing', () => {
    const view = viewOf(compare);
    const { container, rerender } = renderWithIntl(
      <CompareTiles
        view={{ ...view, change: { absolute: 0, relative: 0 } }}
        dataset={us}
        tone="out"
      />,
    );
    expect(screen.getByText('No change')).toBeInTheDocument();
    expect(container.querySelector('svg')).toBeNull();
    rerender(<></>);
    renderWithIntl(
      <CompareTiles
        view={{ ...view, change: { absolute: 1250, relative: null } }}
        dataset={us}
        tone="out"
      />,
    );
    expect(screen.getByText('$12.50 more')).toBeInTheDocument();
  });

  it('has a row per group, with both periods in its name and its shapes', () => {
    const view = viewOf({ ...compare, by: 'parent_category' });
    renderWithIntl(<Dumbbells view={view} dataset={us} />);
    expect(marks()).toHaveLength(view.items?.length ?? 0);
    for (const name of names()) {
      expect(name).toMatch(
        /^.+: \$[\d,.]+, and \$[\d,.]+ before\. (\$[\d,.]+ (more|less)|No change)/,
      );
    }
    // A ring and a dot: the shapes differ, not only the colours.
    const [first] = marks();
    expect(first?.querySelector('.border-2.bg-card')).not.toBeNull();
    expect(first?.querySelector('.bg-current-period')).not.toBeNull();
    const legend = within(screen.getByRole('list', { name: 'Legend' }));
    expect(legend.getAllByRole('listitem').map((item) => plain(item.textContent)?.trim())).toEqual([
      'Oct 1 – 17, 2026',
      'Nov 1 – 17, 2026',
    ]);
  });
});

describe('a comparison with a side missing', () => {
  it('has no line from a value that is not there', () => {
    const whole = viewOf({ kind: 'compare', metric: 'avg', with: lastMonth, by: 'merchant' });
    const [item] = whole.items ?? [];
    if (!item) throw new Error('no groups');
    const known = { value: 2000, count: 1 };
    const missing = { value: null, count: 0 };
    const view: typeof whole = {
      ...whole,
      other: null,
      items: [
        { ...item, key: 'a', current: known, previous: missing, change: null },
        { ...item, key: 'b', current: known, previous: { value: 500, count: 1 } },
      ],
    };
    renderWithIntl(<Dumbbells view={view} dataset={us} />);
    const line = (i: number) => marks()[i]?.querySelector<HTMLElement>('.border-t');
    expect(line(0)).toBeNull();
    expect(line(1)?.style).toMatchObject({ left: '25%', width: '75%' });
    expect(names()[0]).toMatch(/: \$20\.00, and – before\. No data\.$/);
  });
});

describe('the table of a chart', () => {
  const rows = () =>
    screen
      .getAllByRole('row')
      .map((row) => [...row.children].map((cell) => plain(cell.textContent)).join(' | '));

  it('has the values and shares of a breakdown, and its other groups', () => {
    const view = viewOf({ kind: 'breakdown', metric: 'sum', by: 'merchant', limit: 2 });
    renderWithIntl(<BreakdownTable view={view} caption="By merchant" dataset={us} />);
    expect(screen.getByRole('table', { name: 'By merchant' })).toBeInTheDocument();
    expect(rows()).toHaveLength(4);
    expect(rows()[0]).toBe('Group | Amount | Transactions | Share');
    expect(rows()[1]).toMatch(/^Greystar \| \$1,650\.00 \| 1 \| [\d.]+%$/);
    expect(rows()[3]).toMatch(/^Other \(\d+\) \| \$[\d,.]+ \| \d+ \| [\d.]+%$/);
  });

  it('has every bucket of a trend, and the average', () => {
    const view = viewOf(
      { kind: 'trend', metric: 'sum', bucket: 'month' },
      { period: thisYear, direction: 'out' },
    );
    renderWithIntl(<TrendTable view={view} caption="By month" dataset={us} />);
    expect(rows()).toHaveLength(1 + 11 + 1);
    expect(rows()[0]).toBe('Month | Amount | Transactions');
    expect(rows()[11]).toMatch(/^November \(not the whole period\) \| \$[\d,.]+ \| \d+$/);
    expect(rows()[12]).toMatch(/^Average \| \$[\d,.]+ \|/);
  });

  it('has both sides and the change of a comparison', () => {
    const view = viewOf({
      kind: 'compare',
      metric: 'sum',
      with: lastMonth,
      by: 'merchant',
      limit: 2,
    });
    renderWithIntl(<CompareTable view={view} caption="Compared" dataset={us} />);
    expect(rows()).toHaveLength(4);
    expect(rows()[0]).toBe('Group | Nov 1 – 17, 2026 | Oct 1 – 17, 2026 | Change');
    expect(rows()[1]).toMatch(/^.+ \| \$[\d,.]+ \| \$[\d,.]+ \| \$[\d,.]+ (more|less)/);
  });
});
