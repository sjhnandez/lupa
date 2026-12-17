import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { lazy, type ComponentProps } from 'react';
import { beforeAll, describe, expect, it, vi } from 'vitest';

import { defaultSpec } from '@/core/default-spec';
import type { Locale } from '@/core/format';
import type { QuerySpec, View } from '@/core/spec';
import { DATASETS } from '@/data/catalog/datasets';
import type { DatasetId } from '@/data/catalog/types';
import type { QueryAnswer } from '@/server/answer-query';

import { queryAnswer } from '../../../test/helpers/answers';
import { renderWithIntl } from '../../../test/render';

import { AnswerSummary } from './answer-summary';
import { LoadBoundary } from './load-boundary';
import { PERIOD_PRESETS } from './period-presets';

const TODAY = '2026-11-18';
const opening = defaultSpec(TODAY);
const list: View = { kind: 'list' };
const compare: View = { kind: 'compare', metric: 'sum', with: PERIOD_PRESETS.lastMonth };

// Compiling the views the first time can take longer than a test waits.
beforeAll(() =>
  Promise.all([
    import('./transactions-table'),
    import('./trend-figure'),
    import('./compare-figure'),
    import('../charts/tables'),
  ]),
);

const answerTo = (
  view: View,
  filters: QuerySpec['filters'] = opening.filters,
  [datasetId, locale]: [DatasetId, Locale] = ['us', 'en'],
) => queryAnswer(datasetId, TODAY, locale, { v: 1, filters, view });

function show(answer: QueryAnswer, props: Partial<ComponentProps<typeof AnswerSummary>> = {}) {
  const handlers = { onSort: vi.fn(), onPage: vi.fn() };
  renderWithIntl(
    <AnswerSummary answer={answer} dataset={DATASETS.us} sort={null} {...handlers} {...props} />,
  );
  return handlers;
}

/** The tiles as "name: value, change". A non-breaking space is as good as a space here. */
const tiles = () =>
  screen.getAllByRole('term').map((term) => {
    const [value, change] = within(term.parentElement ?? term).getAllByRole('definition');
    const text = [value?.textContent, change?.textContent].filter(Boolean).join(', ');
    return `${term.textContent}: ${text}`.replace(/\s+/g, ' ');
  });
const arrow = (name: string) =>
  screen.getByText(name, { selector: 'dt' }).parentElement?.querySelector('svg');

describe('the tiles', () => {
  it('compare with the same days before, as bad or good news', () => {
    const answer = answerTo(opening.view);
    const { stats } = answer.result;
    if (!stats.previous) throw new Error('no previous period');
    const change = (absolute: number, relative: number | null) => ({ absolute, relative });
    stats.previous.change = {
      outMinor: change(5000, 0.124),
      inMinor: change(0, 0),
      count: change(-3, -0.03),
    };
    show(answer);
    expect(tiles()).toEqual([
      expect.stringMatching(/^Money out: \$[\d,.]+, 12% more than Oct 1 – 17, 2026$/),
      expect.stringMatching(/^Transactions: \d+, 3% less than Oct 1 – 17, 2026$/),
    ]);
    expect(arrow('Money out')).toHaveClass('text-worse');
    expect(arrow('Transactions')).toHaveClass('text-ink-secondary');
  });

  it('give an amount where a percentage says nothing, and no arrow without a change', () => {
    const answer = answerTo(opening.view);
    const { stats } = answer.result;
    if (!stats.previous) throw new Error('no previous period');
    stats.inMinor = 2500;
    stats.previous.change = {
      outMinor: { absolute: 0, relative: 0 },
      inMinor: { absolute: 2500, relative: null },
      count: { absolute: 1, relative: 0.004 },
    };
    show(answer);
    expect(tiles()[0]).toMatch(/, Same as Oct 1 – 17, 2026$/);
    expect(arrow('Money out')).toBeNull();
    expect(tiles()[1]).toBe('Money in: $25.00, $25.00 more than Oct 1 – 17, 2026');
    // Not "0% more".
    expect(tiles()[2]).toMatch(/^Transactions: \d+, 1 more than Oct 1 – 17, 2026$/);
    expect(arrow('Money in')).toHaveClass('text-better');
  });

  it('have no change for dates that are not relative to today', () => {
    const period = { type: 'range', from: '2026-08-01', to: '2026-08-31' } as const;
    show(answerTo(opening.view, { period, direction: 'out' }));
    expect(tiles().every((tile) => /: \$?[\d,.]+$/.test(tile))).toBe(true);
  });

  it("do not repeat a comparison's own number", async () => {
    const answer = answerTo(compare);
    show(answer);
    await screen.findByText('Nov 1 – 17, 2026', { selector: 'dt', normalizer: plain });
    expect(tiles().map((tile) => tile.split(':')[0])).toEqual([
      'Transactions',
      'Nov 1 – 17, 2026',
      'Oct 1 – 17, 2026',
    ]);
  });
});

const plain = (text: string) => text.replace(/\s+/g, ' ');

describe('a chart', () => {
  it('has a heading, a sentence about it, and its table on request', async () => {
    show(answerTo(opening.view));
    const figure = screen.getByRole('figure', { name: 'Breakdown by category' });
    expect(within(figure).getByRole('heading', { level: 3 })).toHaveTextContent(
      'Breakdown by category',
    );
    expect(figure.textContent).toMatch(
      /Housing comes first, with \$[\d,.]+, [\d.]+% of the total\./,
    );
    const toggle = screen.getByRole('button', { name: 'Show as table' });
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
    expect(await screen.findByRole('table')).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: /^Bars/ })).toBeNull();
    await userEvent.click(toggle);
    expect(screen.getByRole('group', { name: /^Bars/ })).toBeInTheDocument();
  });

  it('names the highest of a trend and the largest change of a comparison', async () => {
    const trend = answerTo(
      { kind: 'trend', metric: 'sum', bucket: 'month' },
      {
        ...opening.filters,
        period: PERIOD_PRESETS.thisYear,
      },
    );
    if (trend.result.view.kind !== 'trend') throw new Error('not a trend');
    const highest = trend.result.view.buckets.reduce((a, b) =>
      (b.value ?? 0) > (a.value ?? 0) ? b : a,
    );
    show(trend);
    expect(await screen.findByText(/^The highest is /)).toHaveTextContent(highest.label);
  });

  it('says when nothing changed', async () => {
    const answer = answerTo({ ...compare, by: 'parent_category' });
    if (answer.result.view.kind !== 'compare') throw new Error('not a comparison');
    for (const item of answer.result.view.items ?? []) {
      item.change = { absolute: 0, relative: 0 };
    }
    show(answer);
    expect(await screen.findByText('Nothing changed.')).toBeInTheDocument();
  });

  it('is drawn for a comparison with something on its other side only', async () => {
    const answer = answerTo(compare);
    answer.result.stats.count = 0;
    answer.result.stats.outMinor = 0;
    if (answer.result.view.kind !== 'compare') throw new Error('not a comparison');
    answer.result.view.current = { value: 0, count: 0 };
    show(answer);
    expect(screen.queryByText('No transactions match.')).toBeNull();
    expect(await screen.findByText(/^Oct 1/, { selector: 'dt' })).toBeInTheDocument();
  });
});

describe('the list', () => {
  const sort = { by: 'date', dir: 'desc' } as const;

  it('has a page of rows, with the order in its headers', async () => {
    const answer = answerTo(list);
    const { onSort } = show(answer, { sort });
    const table = await screen.findByRole('table', { name: answer.interpretation.sentence });
    expect(within(table).getAllByRole('row')).toHaveLength(51);
    const header = (name: string) => within(table).getByRole('columnheader', { name });
    expect(header('Date')).toHaveAttribute('aria-sort', 'descending');
    for (const name of ['Merchant', 'Category', 'Account', 'Amount']) {
      expect(header(name)).not.toHaveAttribute('aria-sort');
    }
    await userEvent.click(within(header('Merchant')).getByRole('button'));
    expect(onSort).toHaveBeenLastCalledWith('merchant');
    expect(within(header('Category')).queryByRole('button')).toBeNull();
  });

  it('gives the rest of a row on request, for phones', async () => {
    const answer = answerTo(list);
    if (answer.result.view.kind !== 'list') throw new Error('not a list');
    const [row] = answer.result.view.rows;
    show(answer, { sort });
    const [button] = await screen.findAllByRole('button', { name: /^Details of / });
    if (!button || !row) throw new Error('no rows');
    expect(button).toHaveAccessibleName(`Details of ${row.merchant}, Nov 17, 2026`);
    expect(button).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    const details = document.getElementById(button.getAttribute('aria-controls') ?? '');
    expect(details).toHaveTextContent(`On the statement${row.descriptor}`);
    expect(details).toHaveTextContent(`Account${row.account}`);
    await userEvent.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(details).not.toBeInTheDocument();
  });

  it('turns pages within what there is, and moves to their top', async () => {
    const { onPage } = show(answerTo(list), { sort });
    const next = await screen.findByRole('button', { name: 'Next' });
    const previous = screen.getByRole('button', { name: 'Previous' });
    expect(screen.getByText('1–50, page 1 of 2')).toBeInTheDocument();
    expect(previous).toHaveAttribute('aria-disabled', 'true');
    await userEvent.click(previous);
    expect(onPage).not.toHaveBeenCalled();
    await userEvent.click(next);
    expect(onPage).toHaveBeenCalledExactlyOnceWith(1);
    expect(screen.getByRole('group', { name: /^Expenses/ })).toHaveFocus();
  });

  it('has no pages when one is enough', async () => {
    show(answerTo(list, { ...opening.filters, categories: { include: ['coffee'] } }), { sort });
    await screen.findByRole('table');
    expect(screen.queryByRole('navigation', { name: 'Pages' })).toBeNull();
  });

  it('offers the first page where a link leads past the last', async () => {
    const answer = answerTo(list);
    if (answer.result.view.kind !== 'list') throw new Error('not a list');
    answer.result.view = { ...answer.result.view, rows: [], page: 40 };
    const { onPage } = show(answer, { sort });
    expect(await screen.findByText('There are no transactions on this page.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Go to the first page' }));
    expect(onPage).toHaveBeenCalledWith(0);
  });
});

describe('LoadBoundary', () => {
  it('says what is loading, and only its own part fails', async () => {
    let fail: (reason: Error) => void = () => undefined;
    const Late = lazy(
      () =>
        new Promise<{ default: () => null }>((_, reject) => {
          fail = reject;
        }),
    );
    // React reports an error it caught.
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    renderWithIntl(
      <>
        <p>The rest</p>
        <LoadBoundary>
          <Late />
        </LoadBoundary>
      </>,
    );
    expect(screen.getByText('Loading…')).toBeInTheDocument();
    fail(new Error('gone'));
    expect(await screen.findByRole('alert')).toHaveTextContent("This part didn't load.");
    expect(screen.getByRole('button', { name: 'Reload the page' })).toBeInTheDocument();
    expect(screen.getByText('The rest')).toBeInTheDocument();
    await waitFor(() => {
      expect(log).toHaveBeenCalled();
    });
    log.mockRestore();
  });
});
