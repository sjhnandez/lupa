import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { defaultSpec } from '@/core/default-spec';
import { decodeSpecText, encodeSpec } from '@/core/encode';
import type { QuerySpec } from '@/core/spec';
import { examples } from '@/data/examples';
import type { QueryAnswer } from '@/server/answer-query';
import { explorerCatalog } from '@/server/explorer-catalog';

import { queryAnswer } from '../../../test/helpers/answers';
import { openUrl } from '../../../test/helpers/navigation';
import { renderWithIntl } from '../../../test/render';
import { AskExamples } from '../ask/ask-examples';

import { ExplorerView, type ExplorerProps } from './explorer-view';
import { PERIOD_PRESETS } from './period-presets';

vi.mock('next/navigation', () => import('../../../test/helpers/navigation'));

const TODAY = '2026-11-18';
const opening = defaultSpec(TODAY);
const EXAMPLES = examples('us', 'en', TODAY).map(({ question }) => question);
const withPeriod = (period: QuerySpec['filters']['period']): QuerySpec => ({
  ...opening,
  filters: { ...opening.filters, period },
});
const lastMonth = withPeriod(PERIOD_PRESETS.lastMonth);
const answerTo = (spec: QuerySpec) => queryAnswer('us', TODAY, 'en', spec);

/** Each call to the API waits here until the test answers it. */
type Call = {
  spec: QuerySpec;
  params: URLSearchParams;
  signal: AbortSignal;
  answer: (body: QueryAnswer) => void;
  fail: (status: number) => void;
};
let calls: Call[] = [];

// These load on demand. The first import compiles them, which can take longer than a test waits.
beforeAll(() => Promise.all([import('./filter-panels'), import('./transactions-table')]));

beforeEach(() => {
  calls = [];
  vi.stubGlobal('fetch', (url: string, { signal }: { signal: AbortSignal }) => {
    const params = new URL(url, 'https://lupa.example').searchParams;
    const decoded = decodeSpecText(params.get('s') ?? '');
    if (!decoded.ok) throw new Error('no spec');
    return new Promise<Response>((resolve) => {
      calls.push({
        spec: decoded.value as QuerySpec,
        params,
        signal,
        answer: (body) => {
          resolve(Response.json(body));
        },
        fail: (status) => {
          resolve(Response.json({ error: 'internal' }, { status }));
        },
      });
    });
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function open({ spec, initial }: { spec?: QuerySpec; initial?: ExplorerProps['initial'] } = {}) {
  const shown = spec ?? opening;
  const steps = openUrl(spec ? `/en?s=${encodeSpec(spec)}` : '/en');
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  renderWithIntl(
    <QueryClientProvider client={client}>
      <ExplorerView
        defaultSpec={opening}
        today={TODAY}
        catalog={explorerCatalog('us', 'en')}
        ask={{ enabled: true, examples: EXAMPLES }}
        askBelow={<AskExamples examples={EXAMPLES} enabled demo />}
        initial={
          initial === undefined
            ? {
                request: { datasetId: 'us', spec: shown, locale: 'en', page: 0 },
                answer: answerTo(shown),
                answeredAt: Date.now(),
              }
            : initial
        }
      />
    </QueryClientProvider>,
  );
  return { steps };
}

/** The element that says what came last. There are others, for asking and for an explanation. */
const announced = () => {
  const [last, ...others] = screen
    .getAllByRole('status')
    .filter((region) => region.textContent !== '');
  if (!last || others.length > 0) throw new Error('not one announcement');
  return last;
};
const results = () => screen.getByRole('region', { name: 'Results' });
const moneyOut = () => within(results()).getByText('Money out').nextSibling?.textContent;
const filter = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name} `) });
const choose = async (name: string) => {
  await userEvent.click(filter('Period'));
  await userEvent.click(await screen.findByRole('option', { name }));
};
const shownFor = (spec: QuerySpec) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(
    answerTo(spec).result.stats.outMinor / 100,
  );

describe('ExplorerView', () => {
  it("shows the server's answer without asking again", () => {
    open();
    expect(
      within(results()).getByRole('heading', { name: 'Spending by category this month.' }),
    ).toBeInTheDocument();
    expect(moneyOut()).toBe(shownFor(opening));
    expect(screen.getByRole('figure', { name: 'Breakdown by category' })).toBeVisible();
    expect(calls).toEqual([]);
  });

  it('keeps the previous answer, dimmed, until the next one arrives', async () => {
    const { steps } = open();
    const before = moneyOut();
    await choose('Last month');

    expect(calls).toHaveLength(1);
    expect(calls[0]?.spec).toEqual(lastMonth);
    expect(Object.fromEntries(calls[0]?.params ?? [])).toMatchObject({ ds: 'us', locale: 'en' });
    expect(steps.at(-1)?.query.get('s')).toBe(encodeSpec(lastMonth));
    expect(steps.at(-1)?.history).toBe('push');

    expect(moneyOut()).toBe(before);
    expect(results()).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByRole('tabpanel').firstElementChild).toHaveClass('opacity-60');

    calls[0]?.answer(answerTo(lastMonth));
    await waitFor(() => {
      expect(moneyOut()).toBe(shownFor(lastMonth));
    });
    expect(moneyOut()).not.toBe(before);
    expect(results()).toHaveAttribute('aria-busy', 'false');
    expect(screen.getByRole('tabpanel').firstElementChild).not.toHaveClass('opacity-60');
    expect(announced()).toHaveTextContent(
      `Updated. Spending by category last month. Money out: ${shownFor(lastMonth)}. Transactions: ${String(answerTo(lastMonth).result.stats.count)}`,
    );
  });

  it('goes back to a clean URL for the default view, from what it already has', async () => {
    const { steps } = open();
    await choose('Last month');
    calls[0]?.answer(answerTo(lastMonth));
    await waitFor(() => {
      expect(moneyOut()).toBe(shownFor(lastMonth));
    });
    await choose('This month');
    expect(steps.at(-1)?.query.has('s')).toBe(false);
    expect(moneyOut()).toBe(shownFor(opening));
    expect(calls).toHaveLength(1);
  });

  it('changes only the period, and keeps the rest of the query', async () => {
    const coffee: QuerySpec = {
      v: 1,
      filters: { categories: { include: ['coffee'] } },
      view: { kind: 'total', metric: 'count' },
    };
    open({ spec: coffee });
    expect(filter('Period')).toHaveAccessibleName('Period All dates');
    await choose('Last 30 days');
    expect(calls[0]?.spec).toEqual({
      ...coffee,
      filters: { ...coffee.filters, period: PERIOD_PRESETS.last30Days },
    });
  });

  it('cancels an answer nobody is waiting for', async () => {
    open();
    await choose('Last month');
    await choose('This year');
    expect(calls).toHaveLength(2);
    expect(calls[0]?.signal.aborted).toBe(true);
    expect(calls[1]?.signal.aborted).toBe(false);
    const thisYear = withPeriod(PERIOD_PRESETS.thisYear);
    calls[0]?.answer(answerTo(lastMonth));
    calls[1]?.answer(answerTo(thisYear));
    await waitFor(() => {
      expect(moneyOut()).toBe(shownFor(thisYear));
    });
  });

  it('says so when the answer fails, and tries again without losing the place', async () => {
    open();
    await choose('Last month');
    calls[0]?.fail(504);
    expect(await screen.findByRole('alert')).toHaveTextContent("The results didn't load.");
    expect(within(results()).queryByText('Money out')).toBeNull();

    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(results()).toHaveFocus();
    calls[1]?.answer(answerTo(lastMonth));
    await waitFor(() => {
      expect(moneyOut()).toBe(shownFor(lastMonth));
    });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(results()).toHaveFocus();
  });

  it('makes quick changes one step in the history', async () => {
    const { steps } = open();
    const now = vi.spyOn(Date, 'now');
    const at = (ms: number) => now.mockReturnValue(1_800_000_000_000 + ms);
    at(0);
    await choose('Last month');
    at(400);
    await choose('Last 30 days');
    at(900);
    await choose('Last 90 days');
    at(2500);
    await choose('This year');
    now.mockRestore();
    expect(steps.map((step) => step.history)).toEqual(['push', 'replace', 'replace', 'push']);
  });

  it('asks by itself when the server could not answer', async () => {
    open({ initial: null });
    expect(within(results()).getByText('Loading…')).toBeInTheDocument();
    calls[0]?.answer(answerTo(opening));
    await waitFor(() => {
      expect(moneyOut()).toBe(shownFor(opening));
    });
  });

  const initially = (change: Partial<NonNullable<ExplorerProps['initial']>>) => ({
    initial: {
      request: { datasetId: 'us', spec: opening, locale: 'en', page: 0 } as const,
      answer: answerTo(opening),
      answeredAt: Date.now(),
      ...change,
    },
  });

  it('asks again when the first answer may lack the latest days, and keeps it if that fails', async () => {
    open(initially({ answer: { ...answerTo(opening), upToDate: false } }));
    expect(moneyOut()).toBe(shownFor(opening));
    expect(calls).toHaveLength(1);
    calls[0]?.fail(500);
    await waitFor(() => {
      expect(results()).toHaveAttribute('aria-busy', 'false');
    });
    expect(moneyOut()).toBe(shownFor(opening));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it("knows how old the server's answer is", () => {
    open(initially({ answeredAt: Date.now() - 61_000 }));
    expect(moneyOut()).toBe(shownFor(opening));
    expect(calls).toHaveLength(1);
  });

  it('names a period only once it knows its name', async () => {
    const august = withPeriod({ type: 'range', from: '2026-08-01', to: '2026-08-31' });
    open({ spec: august, initial: null });
    const selected = () => filter('Period').textContent;
    expect(selected()).toBe('Another period');
    calls[0]?.answer(answerTo(august));
    await waitFor(() => {
      expect(selected()).toBe(answerTo(august).interpretation.labels.period);
    });
  });

  it('keeps the page and the order of a list in the URL', async () => {
    const list: QuerySpec = { v: 1, filters: opening.filters, view: { kind: 'list' } };
    const { steps } = open({ spec: list });
    await userEvent.click(await screen.findByRole('button', { name: 'Next' }));
    expect(steps).toHaveLength(1);
    expect(steps[0]?.history).toBe('push');
    expect(steps[0]?.query.get('page')).toBe('2');
    expect(steps[0]?.query.get('s')).toBe(encodeSpec(list));
    expect(calls[0]?.params.get('page')).toBe('1');

    // The focus moves to the top of the list, and is still there when the page arrives.
    const group = screen.getByRole('group', { name: /^Expenses/ });
    expect(group).toHaveFocus();
    const next = screen.getByRole('button', { name: 'Next' });
    expect(next).toHaveAttribute('aria-disabled', 'true');
    const { view } = answerTo(list).result;
    if (view.kind !== 'list') throw new Error('not a list');
    const second = {
      ...view,
      page: 1,
      rows: view.rows.slice(0, 35).map((r) => ({ ...r, id: `2${r.id}` })),
    };
    calls[0]?.answer({ ...answerTo(list), result: { ...answerTo(list).result, view: second } });
    expect(await screen.findByText('51–85, page 2 of 2')).toBeInTheDocument();
    expect(group).toHaveFocus();
    // The totals are those of the first page, so the page has to be said.
    expect(announced().textContent).toMatch(/^Updated\. Expenses .+ 51–85, page 2 of 2$/);

    // Another order starts again from the first page.
    await userEvent.click(screen.getByRole('button', { name: 'Amount' }));
    const byAmount = { ...list, view: { kind: 'list', sort: { by: 'amount', dir: 'desc' } } };
    expect(steps.at(-1)?.query.has('page')).toBe(false);
    expect(calls.at(-1)?.spec).toEqual(byAmount);
    expect(calls.at(-1)?.params.has('page')).toBe(false);
  });

  it('announces an answer that reads like the last one', async () => {
    open();
    const text = announced().textContent;
    const before = announced().firstElementChild;
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Order' }), 'By name');
    // Nothing is said while the old answer stands in for the new one.
    expect(screen.getAllByRole('status').map((region) => region.textContent)).not.toContain(text);
    const [call] = calls;
    if (!call) throw new Error('nothing was asked');
    call.answer({
      ...answerTo(call.spec),
      interpretation: answerTo(opening).interpretation,
    });
    await waitFor(() => {
      expect(announced().textContent).toBe(text);
    });
    // A screen reader hears new elements, not a text that stays.
    expect(announced().firstElementChild).not.toBe(before);
  });

  it('says both sides of a comparison, even with nothing on this one', async () => {
    const compare: QuerySpec = {
      v: 1,
      filters: opening.filters,
      view: { kind: 'compare', metric: 'sum', with: PERIOD_PRESETS.lastMonth },
    };
    const answer = answerTo(compare);
    const { stats, view } = answer.result;
    if (view.kind !== 'compare') throw new Error('not a comparison');
    Object.assign(stats, { count: 0, outMinor: 0, inMinor: 0 });
    view.current = { value: 0, count: 0 };
    view.previous = { value: 12_000, count: 3 };
    open({ spec: compare, initial: null });
    calls[0]?.answer(answer);
    await waitFor(() => {
      expect(announced().textContent.replace(/\s/g, ' ')).toBe(
        'Updated. Spending this month, compared with last month. Nov 1 – 17, 2026: $0.00. Oct 1 – 17, 2026: $120.00',
      );
    });
  });

  it('says when nothing matches', () => {
    open({ spec: { ...opening, filters: { ...opening.filters, text: 'nothing like this' } } });
    expect(within(results()).getByText('No transactions match.')).toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
    expect(announced()).toHaveTextContent(
      'Updated. Spending with “nothing like this” in the description by category this month. No transactions match.',
    );
  });

  it('looks across all dates when asked, and then without the filters', async () => {
    const rent: QuerySpec = {
      v: 1,
      filters: { period: { type: 'last_n_days', n: 3 }, text: 'nothing like this' },
      view: { kind: 'total', metric: 'count' },
    };
    const { steps } = open({ spec: rent });
    const inResults = (name: string) => within(results()).queryByRole('button', { name });
    const widen = inResults('Widen the date range');
    if (!widen) throw new Error('no way out');
    await userEvent.click(widen);
    const anyDate = { ...rent, filters: { text: 'nothing like this' } };
    expect(calls[0]?.spec).toEqual(anyDate);
    expect(steps).toHaveLength(1);
    expect(results()).toHaveFocus();

    // Until the answer is here, a second click must not clear the filters too. The place stays.
    const waiting = screen.getByText('Widen the date range');
    expect(waiting).toHaveClass('invisible');
    waiting.click();
    expect(calls).toHaveLength(1);

    calls[0]?.answer(answerTo(anyDate));
    const clear = await within(results()).findByRole('button', { name: 'Clear filters' });
    await waitFor(() => {
      expect(clear).not.toHaveClass('invisible');
    });
    // Both answers are empty, and the second still says something new.
    expect(announced().textContent).toMatch(/across all dates\. No transactions match\.$/);
    await userEvent.click(clear);
    const noFilters = { ...rent, filters: {} };
    expect(calls[1]?.spec).toEqual(noFilters);
    calls[1]?.answer({ ...answerTo(anyDate), interpretation: answerTo(noFilters).interpretation });
    await waitFor(() => {
      expect(results()).toHaveAttribute('aria-busy', 'false');
    });
    // Two steps, however quick, so that Back goes through both.
    expect(steps.map((step) => step.history)).toEqual(['push', 'push']);
    // Nothing left to change.
    expect(within(results()).getByText('No transactions match.')).toBeInTheDocument();
    expect(within(results()).queryByRole('button')).toBeNull();
  });
});
