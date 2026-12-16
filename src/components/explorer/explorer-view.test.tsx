import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NuqsTestingAdapter, type UrlUpdateEvent } from 'nuqs/adapters/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { defaultSpec } from '@/core/default-spec';
import { decodeSpecText, encodeSpec } from '@/core/encode';
import type { QuerySpec } from '@/core/spec';
import type { QueryAnswer } from '@/server/answer-query';

import { queryAnswer } from '../../../test/helpers/answers';
import { renderWithIntl } from '../../../test/render';

import { ExplorerView, type ExplorerProps } from './explorer-view';
import { PERIOD_PRESETS } from './period-presets';

const TODAY = '2026-11-18';
const opening = defaultSpec(TODAY);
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
  const updates: UrlUpdateEvent[] = [];
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  renderWithIntl(
    <NuqsTestingAdapter
      hasMemory
      searchParams={spec ? { s: encodeSpec(spec) } : {}}
      onUrlUpdate={(event) => updates.push(event)}
    >
      <QueryClientProvider client={client}>
        <ExplorerView
          defaultSpec={opening}
          initial={
            initial === undefined
              ? {
                  request: { datasetId: 'us', spec: shown, locale: 'en' },
                  answer: answerTo(shown),
                  answeredAt: Date.now(),
                }
              : initial
          }
        />
      </QueryClientProvider>
    </NuqsTestingAdapter>,
  );
  return { updates };
}

const results = () => screen.getByRole('region', { name: 'Results' });
const moneyOut = () => within(results()).getByText('Money out').nextSibling?.textContent;
const choose = (name: string) =>
  userEvent.selectOptions(screen.getByRole('combobox', { name: 'Period' }), name);
const shownFor = (spec: QuerySpec) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(
    answerTo(spec).result.stats.outMinor / 100,
  );

describe('ExplorerView', () => {
  it("shows the server's answer without asking again", () => {
    open();
    expect(
      within(results()).getByText('Spending by category this month.', { selector: 'p' }),
    ).toBeInTheDocument();
    expect(moneyOut()).toBe(shownFor(opening));
    expect(screen.getByRole('table', { name: 'Spending by category this month.' })).toBeVisible();
    expect(calls).toEqual([]);
  });

  it('keeps the previous answer, dimmed, until the next one arrives', async () => {
    const { updates } = open();
    const before = moneyOut();
    await choose('Last month');

    expect(calls).toHaveLength(1);
    expect(calls[0]?.spec).toEqual(lastMonth);
    expect(Object.fromEntries(calls[0]?.params ?? [])).toMatchObject({ ds: 'us', locale: 'en' });
    expect(updates.at(-1)?.searchParams.get('s')).toBe(encodeSpec(lastMonth));
    expect(updates.at(-1)?.options.history).toBe('push');

    expect(moneyOut()).toBe(before);
    expect(results()).toHaveAttribute('aria-busy', 'true');
    expect(results().firstElementChild).toHaveClass('opacity-60');

    calls[0]?.answer(answerTo(lastMonth));
    await waitFor(() => {
      expect(moneyOut()).toBe(shownFor(lastMonth));
    });
    expect(moneyOut()).not.toBe(before);
    expect(results()).toHaveAttribute('aria-busy', 'false');
    expect(results().firstElementChild).not.toHaveClass('opacity-60');
    expect(screen.getByRole('status')).toHaveTextContent(
      `Updated. Money out: ${shownFor(lastMonth)}. Transactions: ${String(answerTo(lastMonth).result.stats.count)}`,
    );
  });

  it('goes back to a clean URL for the default view, from what it already has', async () => {
    const { updates } = open();
    await choose('Last month');
    calls[0]?.answer(answerTo(lastMonth));
    await waitFor(() => {
      expect(moneyOut()).toBe(shownFor(lastMonth));
    });
    await choose('This month');
    expect(updates.at(-1)?.searchParams.has('s')).toBe(false);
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
    const period = screen.getByRole('combobox', { name: 'Period' });
    expect(within(period).getByRole('option', { selected: true })).toHaveTextContent('All dates');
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
    const { updates } = open();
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
    expect(updates.map((u) => u.options.history)).toEqual(['push', 'replace', 'replace', 'push']);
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
      request: { datasetId: 'us', spec: opening, locale: 'en' } as const,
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
    const selected = () =>
      within(screen.getByRole('combobox', { name: 'Period' })).getByRole('option', {
        selected: true,
      }).textContent;
    expect(selected()).toBe('Another period');
    calls[0]?.answer(answerTo(august));
    await waitFor(() => {
      expect(selected()).toBe(answerTo(august).interpretation.labels.period);
    });
  });

  it('says when nothing matches', () => {
    open({ spec: { ...opening, filters: { ...opening.filters, text: 'nothing like this' } } });
    expect(within(results()).getByText('No transactions match.')).toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent('Updated. No transactions match.');
  });
});
