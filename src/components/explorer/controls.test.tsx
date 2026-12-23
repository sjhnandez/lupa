import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState, type ReactNode } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { describeSpec, type Locale } from '@/core/describe';
import type { QuerySpec, View } from '@/core/spec';
import { validateSpec } from '@/core/validate';
import { describeDataset, specCatalog, type DatasetId } from '@/data/catalog';
import { DATASETS } from '@/data/catalog/datasets';
import { explorerCatalog } from '@/server/explorer-catalog';

import { renderWithIntl } from '../../../test/render';

import { FilterBar } from './filter-bar';
import { PERIOD_PRESETS } from './period-presets';
import { ViewBar } from './view-bar';

const TODAY = '2026-11-18';
beforeAll(() => import('./filter-panels'));

/** The filters and the view's controls over a spec held in state. Every spec they make must be valid. */
function open(
  start: QuerySpec,
  {
    datasetId = 'us',
    locale = 'en',
    updated = null,
  }: { datasetId?: DatasetId; locale?: Locale; updated?: ReactNode } = {},
) {
  let current = start;
  const catalog = explorerCatalog(datasetId, locale);
  const ctx = { today: TODAY, weekStart: DATASETS[datasetId].weekStart };

  function Harness() {
    const [spec, setSpec] = useState(start);
    const [names, setNames] = useState<Record<string, string>>({});
    const { labels } = describeSpec(spec, locale, describeDataset(datasetId));
    const onChange = (next: QuerySpec) => {
      const result = validateSpec(JSON.parse(JSON.stringify(next)), specCatalog(datasetId));
      if (!result.ok) throw new Error(JSON.stringify(result.errors));
      current = next;
      setSpec(next);
    };
    return (
      <>
        <FilterBar
          spec={spec}
          onChange={onChange}
          dataset={DATASETS[datasetId]}
          catalog={catalog}
          ctx={ctx}
          labels={labels}
          merchantNames={names}
          updated={updated}
          onMerchantNames={(more) => {
            setNames({ ...names, ...more });
          }}
        />
        <ViewBar
          spec={spec}
          onChange={onChange}
          ctx={ctx}
          parents={new Set(catalog.categories.filter((c) => !c.parentId).map((c) => c.id))}
          comparedWith={labels.view}
        />
      </>
    );
  }
  renderWithIntl(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <Harness />
    </QueryClientProvider>,
    { locale },
  );
  return { spec: () => current };
}

const spec = (filters: QuerySpec['filters'] = {}, view: View = { kind: 'list' }): QuerySpec => ({
  v: 1,
  filters,
  view,
});
const menu = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name} `) });
const option = (name: string | RegExp) => screen.findByRole('option', { name });
/** The options of the open panel: native selects have options too. */
const inList = () => within(screen.getByRole('listbox')).getAllByRole('option');
const user = userEvent.setup();

describe('filter menus', () => {
  it('open on a click and close with Escape, which returns the focus', async () => {
    open(spec());
    const button = menu('Period');
    expect(button).toHaveAttribute('aria-expanded', 'false');
    await user.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(await screen.findByRole('dialog', { name: 'Period' })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(button).toHaveFocus();
  });

  it('close when the visitor clicks or moves elsewhere', async () => {
    open(spec());
    await user.click(menu('Amount'));
    await screen.findByRole('dialog');
    await user.click(document.body);
    expect(screen.queryByRole('dialog')).toBeNull();

    await user.click(menu('Amount'));
    await user.click(await screen.findByRole('button', { name: 'Apply' }));
    await user.click(menu('Amount'));
    (await screen.findByRole('button', { name: 'Apply' })).focus();
    await user.tab();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('combobox', { name: 'Direction' })).toHaveFocus();
  });
});

describe('the sheet on a phone', () => {
  it('says what changed, since nothing outside it is heard', async () => {
    // jsdom has the dialog element, and none of its methods.
    HTMLDialogElement.prototype.showModal = function showModal() {
      this.open = true;
    };
    open(spec(), { updated: 'Updated. All transactions.' });
    await user.click(screen.getByRole('button', { name: 'Filters (0)' }));
    const sheet = await screen.findByRole('dialog', { name: 'Filters' });
    expect(within(sheet).getByRole('status')).toHaveTextContent('Updated. All transactions.');
  });
});

describe('period', () => {
  it('is chosen with the keyboard, and the current one has the check mark', async () => {
    const { spec: now } = open(spec({ period: PERIOD_PRESETS.lastMonth }));
    menu('Period').focus();
    await user.keyboard('{Enter}');
    expect(await option('Last month')).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('listbox')).toHaveFocus();
    await user.keyboard('{ArrowDown}{ArrowDown}{Enter}');
    expect(now().filters.period).toEqual(PERIOD_PRESETS.last90Days);
    expect(menu('Period')).toHaveAccessibleName('Period Last 90 days');
    expect(menu('Period')).toHaveFocus();

    await user.keyboard('{Enter}');
    await option('All dates');
    await user.keyboard('{End} ');
    expect(now().filters.period).toBeUndefined();
  });

  it('can be a range of dates, checked before it is used', async () => {
    const { spec: now } = open(spec({ period: PERIOD_PRESETS.thisMonth }));
    await user.click(menu('Period'));
    const from = await screen.findByLabelText('From');
    const to = screen.getByLabelText('To');
    expect(from).toHaveValue('2026-11-01');
    expect(to).toHaveValue('2026-11-18');
    const apply = screen.getByRole('button', { name: 'Apply' });

    await user.clear(from);
    await user.type(from, '2026-11-30');
    await user.click(apply);
    const message = 'Choose dates from May 19, 2025 to Nov 18, 2026, the earlier one first.';
    expect(screen.getByRole('alert')).toHaveTextContent(message);
    expect(from).toHaveAccessibleDescription(message);
    expect(now().filters.period).toEqual(PERIOD_PRESETS.thisMonth);

    await user.clear(from);
    await user.type(from, '2026-08-01');
    expect(screen.queryByRole('alert')).toBeNull();
    await user.clear(to);
    await user.click(apply);
    expect(now().filters.period).toEqual({ type: 'range', from: '2026-08-01' });
  });
});

describe('dates the data does not have', () => {
  it.each([
    ['0020-10-01', '2026-10-31'],
    ['2025-01-01', '2026-10-31'],
    ['2026-10-01', '2027-10-31'],
    ['', ''],
  ])('are refused: %j to %j', async (first, last) => {
    const { spec: now } = open(spec());
    await user.click(menu('Period'));
    const from = await screen.findByLabelText('From');
    if (first) await user.type(from, first);
    if (last) await user.type(screen.getByLabelText('To'), last);
    await user.click(screen.getByRole('button', { name: 'Apply' }));
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(now().filters).toEqual({});
  });

  it('are brought inside it when a link has them', async () => {
    open(spec({ period: { type: 'range', from: '2024-01-01', to: '2027-12-31' } }));
    await user.click(menu('Period'));
    expect(await screen.findByLabelText('From')).toHaveValue('2025-05-19');
    expect(screen.getByLabelText('To')).toHaveValue(TODAY);
  });
});

describe('category', () => {
  it('offers both levels, and a parent stands for its children', async () => {
    const { spec: now } = open(spec({ categories: { exclude: ['rent'] } }));
    await user.click(menu('Category'));
    const field = await screen.findByRole('combobox', { name: 'Search categories' });
    expect(field).toHaveFocus();
    expect(inList().length).toBe(53);

    await user.type(field, 'food');
    await user.keyboard('{ArrowDown}');
    expect(field).toHaveAttribute('aria-activedescendant', (await option('Food and drink')).id);
    await user.keyboard('{Enter}');
    expect(now().filters.categories).toEqual({ include: ['food'], exclude: ['rent'] });
    expect(await option('Coffee')).toHaveAttribute('aria-selected', 'true');

    await user.click(await option('Coffee'));
    expect(field).toHaveFocus();
    expect(now().filters.categories?.include).toEqual([
      'groceries',
      'restaurants',
      'delivery',
      'bars',
    ]);
    expect(await option('Food and drink (some)')).toHaveAttribute('aria-selected', 'false');
    expect(menu('Category')).toHaveAccessibleName('Category Groceries +3');
  });

  it('searches by the start of words, without accents', async () => {
    open(spec(), { datasetId: 'co', locale: 'es' });
    await user.click(menu('Categoría'));
    const field = await screen.findByRole('combobox', { name: 'Buscar categorías' });
    await user.type(field, 'cafe');
    expect(inList().map((o) => o.textContent)).toEqual(['Comida y bebida', 'Café']);
    await user.clear(field);
    await user.type(field, 'zzz');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(field).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByText('Nada coincide.')).toBeInTheDocument();
  });
});

describe('merchant', () => {
  const asked: string[] = [];
  const merchants: Partial<Record<string, object[]>> = {
    starbux: [{ id: 'us_starbucks', name: 'Starbucks', match: 'similar' }],
    uber: [
      { id: 'us_uber', name: 'Uber', match: 'exact' },
      { id: 'us_uber_eats', name: 'Uber Eats', match: 'word' },
    ],
  };
  beforeEach(() => {
    asked.length = 0;
    vi.stubGlobal('fetch', (url: string) => {
      const params = new URL(url, 'https://x').searchParams;
      const q = params.get('q') ?? '';
      asked.push(`${String(params.get('ds'))} ${q}`);
      if (q === 'broken') return Promise.resolve(new Response('{}', { status: 500 }));
      return Promise.resolve(Response.json({ merchants: merchants[q] ?? [] }));
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('searches once the visitor stops typing, and adds several', async () => {
    const { spec: now } = open(spec());
    await user.click(menu('Merchant'));
    const field = await screen.findByRole('combobox', { name: 'Search merchants' });
    expect(screen.getByText(/Type a name/)).toBeInTheDocument();

    await user.type(field, 'starbux');
    await option('Starbucks');
    expect(asked).toEqual(['us starbux']);
    expect(screen.getByRole('group', { name: 'Similar names' })).toBeInTheDocument();
    await user.keyboard('{ArrowDown}{Enter}');
    expect(now().filters.merchants).toEqual({ include: ['us_starbucks'] });
    expect(menu('Merchant')).toHaveAccessibleName('Merchant Starbucks');

    expect(field).toHaveValue('');
    await user.type(field, 'uber');
    await user.click(await option('Uber'));
    expect(now().filters.merchants).toEqual({ include: ['us_starbucks', 'us_uber'] });

    const chosen = screen.getByRole('group', { name: 'Chosen' });
    await user.click(within(chosen).getByRole('option', { name: 'Starbucks' }));
    expect(now().filters.merchants).toEqual({ include: ['us_uber'] });
    await user.click(within(chosen).getByRole('option', { name: 'Uber' }));
    expect(now().filters).toEqual({});
  });

  it('never says that nothing matches while it is still searching', async () => {
    open(spec());
    await user.click(menu('Merchant'));
    const said = new Set<string | null>();
    const status = (await screen.findByRole('combobox', { name: 'Search merchants' })).parentElement
      ?.lastElementChild;
    const watch = new MutationObserver(() => said.add(status?.textContent ?? null));
    if (status) watch.observe(status, { childList: true, characterData: true, subtree: true });
    await user.type(screen.getByRole('combobox', { name: 'Search merchants' }), 'starbux');
    await user.click(await option('Starbucks'));
    await new Promise((resolve) => setTimeout(resolve, 400));
    watch.disconnect();
    expect([...said]).toContain('Searching…');
    expect([...said]).not.toContain('Nothing matches.');
  });

  it('keeps the highlight on its merchant when new results arrive', async () => {
    open(spec());
    await user.click(menu('Merchant'));
    const field = await screen.findByRole('combobox', { name: 'Search merchants' });
    await user.type(field, 'uber');
    const eats = await option('Uber Eats');
    await user.keyboard('{ArrowDown}{ArrowDown}');
    expect(field).toHaveAttribute('aria-activedescendant', eats.id);
    // "Uber Eats" moves up once Uber is chosen; before, the highlight stayed on the second place.
    await user.click(await option('Uber'));
    await user.type(field, 'uber');
    await option('Uber Eats');
    expect(field).not.toHaveAttribute('aria-activedescendant');
  });

  it('says when nothing is found, and when the search fails', async () => {
    open(spec());
    await user.click(menu('Merchant'));
    const field = await screen.findByRole('combobox', { name: 'Search merchants' });
    await user.type(field, 'zzz');
    expect(await screen.findByText('Nothing matches.')).toBeInTheDocument();
    await user.clear(field);
    await user.type(field, 'broken');
    expect(await screen.findByText(/The search didn't work/)).toBeInTheDocument();
  });

  it('stops at the most a query can hold', async () => {
    const full = [...specCatalog('us').merchants].slice(0, 50);
    open(spec({ merchants: { include: full } }));
    await user.click(menu('Merchant'));
    await user.type(await screen.findByRole('combobox', { name: 'Search merchants' }), 'uber');
    await waitFor(() => {
      expect(asked).toEqual(['us uber']);
    });
    expect(screen.getByText('You can choose up to 50 merchants.')).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Found' })).toBeNull();
  });
});

describe('amount', () => {
  const fill = async (min: string, max: string) => {
    await user.click(menu('Amount'));
    const low = await screen.findByLabelText('At least');
    const high = screen.getByLabelText('At most');
    await user.clear(low);
    await user.clear(high);
    if (min) await user.type(low, min);
    if (max) await user.type(high, max);
    await user.keyboard('{Enter}');
  };

  it.each([
    ['25', '', { min: 25 }, '$25 or more'],
    ['', '$1,250.50', { max: 1250.5 }, '$1,250.50 or less'],
    ['10', '20', { min: 10, max: 20 }, '$10 to $20'],
    ['0', '', { min: 0 }, '$0 or more'],
  ])('reads %j to %j', async (min, max, amount, shown) => {
    const { spec: now } = open(spec());
    await fill(min, max);
    expect(now().filters.amount).toEqual(amount);
    expect(menu('Amount')).toHaveAccessibleName(`Amount ${shown}`);
  });

  it.each([
    ['abc', '', 'Write “At least” as a number', ['At least']],
    ['1.250,50', '', 'Write “At least” as a number', ['At least']],
    ['-5', '', 'Write “At least” as a number', ['At least']],
    ['9999999999999', '', 'Write “At least” as a number', ['At least']],
    ['5', 'abc', 'Write “At most” as a number', ['At most']],
    ['abc', 'def', 'Write both amounts as numbers', ['At least', 'At most']],
    ['20', '10', 'The first amount has to be the smaller one', ['At least', 'At most']],
  ])('refuses %j to %j, and says which is wrong', async (min, max, message, wrong) => {
    const { spec: now } = open(spec());
    await fill(min, max);
    expect(screen.getByRole('alert')).toHaveTextContent(message);
    for (const name of ['At least', 'At most']) {
      const field = screen.getByLabelText(name);
      expect(field).toHaveAttribute('aria-invalid', String(wrong.includes(name)));
      // The hint is about both, and the problem only about its own.
      expect(field).toHaveAccessibleDescription(
        `${wrong.includes(name) ? `${screen.getByRole('alert').textContent} ` : ''}In USD. Leave one empty for no limit.`,
      );
    }
    expect(screen.getByLabelText(wrong[0] ?? '')).toHaveFocus();
    expect(now().filters).toEqual({});
  });

  it.each<[DatasetId, Locale, string, string]>([
    ['us', 'en', 'Amount', '1,250.5'],
    ['us', 'es', 'Monto', '1,250.5'],
    ['co', 'es', 'Monto', '1.250,5'],
  ])('shows how to write an amount for %s in %s', async (datasetId, locale, name, example) => {
    open(spec(), { datasetId, locale });
    await user.click(menu(name));
    await screen.findByRole('dialog', { name });
    await waitFor(() => {
      expect(document.activeElement?.tagName).toBe('INPUT');
    });
    await user.keyboard('abc{Enter}');
    expect(screen.getByRole('alert')).toHaveTextContent(example);
  });

  it('is removed by emptying it', async () => {
    const { spec: now } = open(spec({ amount: { min: 1250.5 } }));
    await user.click(menu('Amount'));
    expect(await screen.findByLabelText('At least')).toHaveValue('1,250.5');
    await user.click(menu('Amount'));
    await fill('', '');
    expect(now().filters).toEqual({});
  });

  it('reads and writes Colombian separators', async () => {
    const { spec: now } = open(spec({ amount: { max: 20000 } }), {
      datasetId: 'co',
      locale: 'es',
    });
    await user.click(menu('Monto'));
    expect(await screen.findByLabelText('Máximo')).toHaveValue('20.000');
    await user.type(screen.getByLabelText('Mínimo'), '1.500,5');
    await user.keyboard('{Enter}');
    expect(now().filters.amount).toEqual({ min: 1500.5, max: 20000 });
  });
});

describe('account and direction', () => {
  it('are plain lists', async () => {
    const { spec: now } = open(spec());
    await user.selectOptions(
      screen.getByRole('combobox', { name: 'Account' }),
      'Credit card ••9034',
    );
    await user.selectOptions(screen.getByRole('combobox', { name: 'Direction' }), 'Money in');
    expect(now().filters).toEqual({ accounts: ['us_credit'], direction: 'in' });
    await user.selectOptions(screen.getByRole('combobox', { name: 'Account' }), 'All');
    await user.selectOptions(
      screen.getByRole('combobox', { name: 'Direction' }),
      'Money in and out',
    );
    expect(now().filters).toEqual({});
  });

  it('show two accounts from a link', () => {
    open(spec({ accounts: ['us_checking', 'us_credit'] }));
    expect(screen.getByRole('combobox', { name: 'Account' })).toHaveDisplayValue(
      'Checking ••4821, Credit card ••9034',
    );
  });
});

describe('other conditions', () => {
  it('are named, and removed one at a time', async () => {
    const { spec: now } = open(
      spec({
        categories: { include: ['food'], exclude: ['bars', 'coffee'] },
        kinds: ['refund'],
        weekdays: ['sat', 'sun'],
        text: 'TST',
        includeTransfers: true,
      }),
    );
    const list = screen.getByRole('list', { name: 'More filters' });
    const names = () =>
      within(list)
        .getAllByRole('button')
        .map((b) => b.getAttribute('aria-label'));
    expect(names()).toEqual([
      'Remove: Not Bars',
      'Remove: Not Coffee',
      'Remove: Refunds',
      'Remove: Weekends',
      'Remove: Contains “TST”',
      'Remove: With transfers between accounts',
    ]);
    await user.click(screen.getByRole('button', { name: 'Remove: Not Bars' }));
    expect(now().filters.categories).toEqual({ include: ['food'], exclude: ['coffee'] });
    await user.click(screen.getByRole('button', { name: 'Remove: Weekends' }));
    await user.click(screen.getByRole('button', { name: 'Remove: Contains “TST”' }));
    await user.click(
      screen.getByRole('button', { name: 'Remove: With transfers between accounts' }),
    );
    await user.click(screen.getByRole('button', { name: 'Remove: Refunds' }));
    await user.click(screen.getByRole('button', { name: 'Remove: Not Coffee' }));
    expect(now().filters).toEqual({ categories: { include: ['food'] } });
    expect(screen.queryByRole('list', { name: 'More filters' })).toBeNull();
  });

  it('hand the focus to the next one, and the last to the filters', async () => {
    open(spec({ kinds: ['refund'], weekdays: ['sat', 'sun'], text: 'TST' }));
    const remove = (name: string) => screen.getByRole('button', { name: `Remove: ${name}` });
    await user.click(remove('Refunds'));
    expect(remove('Weekends')).toHaveFocus();
    // Nothing comes after the last one, so it is the one before.
    await user.click(remove('Contains “TST”'));
    expect(remove('Weekends')).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('group', { name: 'Filters' })).toHaveFocus();
  });

  it('go with "Clear filters", which keeps the view', async () => {
    const total: View = { kind: 'total', metric: 'avg' };
    const { spec: now } = open(spec({ text: 'x', direction: 'out' }, total));
    expect(screen.getByRole('button', { name: 'Filters (2)' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(now()).toEqual(spec({}, total));
  });
});

describe('view', () => {
  const tab = (name: string) => screen.getByRole('tab', { name });
  const select = (name: string, value: string) =>
    user.selectOptions(screen.getByRole('combobox', { name }), value);

  it('is a row of tabs: arrows move, Enter opens', async () => {
    const { spec: now } = open(spec({ period: PERIOD_PRESETS.thisMonth }));
    expect(tab('Transactions')).toHaveAttribute('aria-selected', 'true');
    tab('Transactions').focus();
    await user.keyboard('{ArrowRight}{ArrowRight}');
    expect(tab('Breakdown')).toHaveFocus();
    expect(now().view.kind).toBe('list');
    await user.keyboard('{Enter}');
    expect(now().view).toEqual({ kind: 'breakdown', metric: 'sum', by: 'parent_category' });
    expect(tab('Breakdown')).toHaveAttribute('aria-selected', 'true');
    await user.keyboard('{End}');
    expect(tab('Compare')).toHaveFocus();
    await user.keyboard('{ArrowRight}');
    expect(tab('Transactions')).toHaveFocus();
    await user.keyboard('{ArrowLeft}{Home}');
    expect(tab('Transactions')).toHaveFocus();
    expect(screen.getAllByRole('tab').filter((t) => t.tabIndex === 0)).toEqual([tab('Breakdown')]);
  });

  it("leaves the browser's own shortcuts alone, as its filters do", async () => {
    open(spec({}));
    await user.click(screen.getByRole('button', { name: /^Period / }));
    const list = await screen.findByRole('listbox', { name: 'Period' });
    expect(fireEvent.keyDown(list, { key: 'ArrowDown' })).toBe(false);
    for (const key of ['ArrowUp', 'ArrowDown', 'Home', 'End', ' ']) {
      expect(fireEvent.keyDown(list, { key, metaKey: true })).toBe(true);
    }
    expect(list).toBeInTheDocument();
    await user.keyboard('{Escape}');
    tab('Transactions').focus();
    for (const modifier of ['altKey', 'ctrlKey', 'metaKey', 'shiftKey']) {
      // False when something prevented it.
      expect(fireEvent.keyDown(tab('Transactions'), { key: 'ArrowLeft', [modifier]: true })).toBe(
        true,
      );
    }
    expect(tab('Transactions')).toHaveFocus();
  });

  it('a list has an order and a number of rows', async () => {
    const { spec: now } = open(spec());
    await select('Order', 'Largest first');
    await select('How many', 'Top 25');
    expect(now().view).toEqual({ kind: 'list', sort: { by: 'amount', dir: 'desc' }, limit: 25 });
    await select('Order', 'Newest first');
    await select('How many', 'All');
    expect(now().view).toEqual({ kind: 'list' });
  });

  it('a breakdown has a figure, groups, an order and a number', async () => {
    const { spec: now } = open(
      spec({}, { kind: 'breakdown', metric: 'sum', by: 'merchant', limit: 7 }),
    );
    expect(screen.getByRole('combobox', { name: 'How many' })).toHaveDisplayValue('Top 7');
    await select('Show', 'Average amount');
    await select('Order', 'Smallest first');
    await select('How many', 'Top 10');
    expect(now().view).toEqual({
      kind: 'breakdown',
      metric: 'avg',
      by: 'merchant',
      sort: 'value_asc',
    });
  });

  it('keeps the number of days of the week in its place, whatever is chosen', async () => {
    const { spec: now } = open(spec({}, { kind: 'breakdown', metric: 'sum', by: 'weekday' }));
    const many = screen.getByRole('combobox', { name: 'How many' });
    expect(many).toHaveDisplayValue('All');
    await select('How many', 'Top 3');
    expect(now().view).toMatchObject({ by: 'weekday', limit: 3 });
    // It used to go away with this, and the focus with it.
    await select('How many', 'All');
    expect(now().view).not.toHaveProperty('limit');
    expect(many).toBeInTheDocument();
    expect(many).toHaveFocus();
  });

  it('a week keeps its order until asked otherwise', () => {
    open(spec({}, { kind: 'breakdown', metric: 'sum', by: 'weekday' }));
    expect(screen.getByRole('combobox', { name: 'Order' })).toHaveDisplayValue('By day');
  });

  it('a trend has a unit', async () => {
    const { spec: now } = open(spec({}, { kind: 'trend', metric: 'sum', bucket: 'month' }));
    await select('Every', 'Week');
    expect(now().view).toEqual({ kind: 'trend', metric: 'sum', bucket: 'week' });
  });

  it('a comparison follows the period, and can be grouped', async () => {
    const { spec: now } = open(spec({ period: PERIOD_PRESETS.thisMonth }));
    await user.click(tab('Compare'));
    expect(screen.getByRole('combobox', { name: 'Compare with' })).toHaveDisplayValue(
      'The period before',
    );
    await select('Compare with', 'A year earlier');
    expect(now().view).toMatchObject({ with: { offset: -12 } });
    await user.click(menu('Period'));
    await user.click(await option('Last month'));
    expect(now().view).toMatchObject({ with: { offset: -13 } });

    expect(screen.queryByRole('combobox', { name: 'How many' })).toBeNull();
    await select('Group by', 'Merchant');
    await select('How many', 'Top 5');
    expect(now().view).toMatchObject({ by: 'merchant', limit: 5 });
    await select('Group by', 'Nothing');
    expect(now().view).not.toHaveProperty('by');
    expect(now().view).not.toHaveProperty('limit');
  });

  it('a comparison always has a period', async () => {
    const { spec: now } = open(
      spec(
        { period: PERIOD_PRESETS.lastMonth, text: 'x' },
        { kind: 'compare', metric: 'sum', with: { type: 'last_n_days', n: 7 } },
      ),
    );
    await user.click(menu('Period'));
    await option('This month');
    expect(inList().map((o) => o.textContent)).not.toContain('All dates');
    await user.click(await option('This year'));
    const compared = screen.getByRole('combobox', { name: 'Compare with' });
    expect(within(compared).queryByRole('option', { name: 'A year earlier' })).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(now().filters).toEqual({ period: PERIOD_PRESETS.thisMonth });
    expect(compared).toHaveDisplayValue('The period before');
  });

  it('names a comparison from a link that is neither', () => {
    open(
      spec(
        { period: PERIOD_PRESETS.thisMonth },
        { kind: 'compare', metric: 'sum', with: { type: 'last_n_days', n: 7 } },
      ),
    );
    expect(screen.getByRole('combobox', { name: 'Compare with' })).toHaveDisplayValue(
      /past 7 days/,
    );
  });
});
