import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, fn, userEvent, within } from 'storybook/test';

import { defaultSpec } from '@/core/default-spec';
import type { QuerySpec, View } from '@/core/spec';
import { DATASETS } from '@/data/catalog/datasets';

import { queryAnswer } from '../../../test/helpers/answers';

import { AnswerSummary } from './answer-summary';
import { PERIOD_PRESETS } from './period-presets';

const TODAY = '2026-11-18';
const opening = defaultSpec(TODAY);
const year = PERIOD_PRESETS.thisYear;

const us = (view: View, filters: QuerySpec['filters'] = opening.filters) => ({
  answer: queryAnswer('us', TODAY, 'en', { v: 1, filters, view }),
});
const co = (view: View, filters: QuerySpec['filters'] = opening.filters) => ({
  answer: queryAnswer('co', TODAY, 'es', { v: 1, filters, view }),
  dataset: DATASETS.co,
});
const spanish = { globals: { locale: 'es' } };
const phone = { globals: { viewport: { value: 'mobile1' } } };

const meta = {
  title: 'Explorer/AnswerSummary',
  component: AnswerSummary,
  args: {
    ...us(opening.view),
    dataset: DATASETS.us,
    isPending: false,
    wayOut: null,
    sort: null,
    onSort: fn(),
    onPage: fn(),
  },
} satisfies Meta<typeof AnswerSummary>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Charts other than the bars load on demand. */
const LOAD = { timeout: 5000 };

export const Breakdown: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    // One tab stop, and the arrows move. The tooltip shows what the name says.
    const bars = within(canvas.getByRole('group', { name: /^Bars/ })).getAllByRole('img');
    await expect(bars.filter((bar) => bar.tabIndex === 0)).toEqual([bars[0]]);
    await expect(bars[0]).toHaveAccessibleName(/^Housing: \$[\d,.]+, \d+ transactions\.$/);
    bars[0]?.focus();
    await userEvent.keyboard('{ArrowDown}');
    await expect(bars[1]).toHaveFocus();
    await expect(canvas.getByText(/of the total$/)).toBeVisible();
    await userEvent.keyboard('{Escape}');
    await expect(canvas.queryByText(/of the total$/)).toBeNull();
  },
};
export const BreakdownSpanish: Story = { ...spanish, args: co(opening.view) };
export const BreakdownPhone: Story = phone;
export const BreakdownWithOther: Story = {
  args: us({ kind: 'breakdown', metric: 'sum', by: 'merchant', limit: 5 }),
};
export const BreakdownAsTable: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const toggle = canvas.getByRole('button', { name: 'Show as table' });
    await userEvent.click(toggle);
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    const table = await canvas.findByRole('table', {}, LOAD);
    await expect(within(table).getByRole('rowheader', { name: 'Housing' })).toBeVisible();
    await expect(canvas.queryByRole('group', { name: /^Bars/ })).toBeNull();
  },
};
/** Averages have no shares. */
export const BreakdownOfAverages: Story = {
  args: us({ kind: 'breakdown', metric: 'avg', by: 'merchant', limit: 5 }),
};
export const Weekdays: Story = {
  args: us({ kind: 'breakdown', metric: 'count', by: 'weekday' }),
};

const hasChart =
  (name: RegExp): NonNullable<Story['play']> =>
  async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole('group', { name }, LOAD)).toBeVisible();
  };

/** Turns the chart into its table, whose first column has this row. */
const asTable =
  (row: RegExp): NonNullable<Story['play']> =>
  async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const toggle = { name: /^(Show as table|Ver como tabla)$/ };
    await userEvent.click(await canvas.findByRole('button', toggle, LOAD));
    const table = within(await canvas.findByRole('table', {}, LOAD));
    await expect(table.getByRole('rowheader', { name: row })).toBeVisible();
  };

const months: View = { kind: 'trend', metric: 'sum', bucket: 'month' };
const daily: View = { kind: 'trend', metric: 'sum', bucket: 'day' };
export const TrendByMonth: Story = {
  args: us(months, { period: year, direction: 'out' }),
  play: hasChart(/^Columns/),
};
export const TrendByMonthSpanish: Story = {
  ...spanish,
  args: co(months, { period: year, direction: 'out' }),
  play: hasChart(/^Columnas/),
};
export const TrendAsTable: Story = {
  args: us(months, { period: year, direction: 'out' }),
  play: asTable(/^Average$/),
};
export const TrendAsTableSpanish: Story = {
  ...spanish,
  args: co(months, { period: year, direction: 'out' }),
  play: asTable(/^Promedio$/),
};
export const TrendByWeekPhone: Story = {
  ...phone,
  args: us({ kind: 'trend', metric: 'count', bucket: 'week' }, {}),
  play: hasChart(/^Columns/),
};
export const TrendByDay: Story = {
  args: us(daily),
  play: async (context) => {
    await hasChart(/^Line/)(context);
    // The newest day is the tab stop; only it and its neighbours are in the page.
    const days = within(context.canvasElement).getAllByRole('img');
    await expect(days.length).toBeLessThanOrEqual(3);
    const last = days.at(-1);
    await expect(last).toHaveAccessibleName(/^Nov 17: /);
    last?.focus();
    await userEvent.keyboard('{ArrowLeft}{ArrowLeft}{Home}');
    await expect(document.activeElement).toHaveAccessibleName(/^Nov 1: /);
  },
};
export const TrendByDaySpanish: Story = {
  ...spanish,
  args: co(daily, {}),
  play: hasChart(/^Línea/),
};

const before: View = { kind: 'compare', metric: 'sum', with: PERIOD_PRESETS.lastMonth };
export const Compare: Story = {
  args: us(before),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText(/(more|less) \(\d+%\)$/, {}, LOAD)).toBeVisible();
    await expect(canvas.getByText(/cut to the same number of days/)).toBeVisible();
  },
};
export const CompareGrouped: Story = {
  args: us({ ...before, by: 'parent_category' }),
  play: hasChart(/^Changes/),
};
export const CompareGroupedSpanish: Story = {
  ...spanish,
  args: co({ ...before, by: 'merchant', limit: 5 }),
  play: hasChart(/^Cambios/),
};
export const CompareSpanish: Story = {
  ...spanish,
  args: co(before),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText(/(más|menos) \(\d+%\)$/, {}, LOAD)).toBeVisible();
  },
};
export const CompareAsTable: Story = {
  args: us({ ...before, by: 'merchant', limit: 5 }),
  play: asTable(/^Other \(\d+\)$/),
};
export const CompareAsTableSpanish: Story = {
  ...spanish,
  args: co({ ...before, by: 'merchant', limit: 5 }),
  play: asTable(/^Otros \(\d+\)$/),
};
export const CompareGroupedPhone: Story = {
  ...phone,
  args: us({ ...before, by: 'category', limit: 5 }),
  play: hasChart(/^Changes/),
};

/** The comparison's other side is before the data starts. */
export const CompareWithNoData: Story = {
  args: us(
    {
      kind: 'compare',
      metric: 'sum',
      with: { type: 'range', from: '2024-01-01', to: '2024-01-31' },
    },
    { period: { type: 'range', from: '2026-01-01', to: '2026-01-31' }, direction: 'out' },
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText(/isn't a fair comparison/, {}, LOAD)).toBeVisible();
    await expect(canvas.getByText('No data')).toBeVisible();
  },
};

export const Total: Story = { args: us({ kind: 'total', metric: 'avg' }) };
export const TotalSpanish: Story = { ...spanish, args: co({ kind: 'total', metric: 'avg' }) };

const list: View = { kind: 'list' };
export const Transactions: Story = {
  args: { ...us(list), sort: { by: 'date', dir: 'desc' } },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const date = await canvas.findByRole('columnheader', { name: 'Date' }, LOAD);
    await expect(date).toHaveAttribute('aria-sort', 'descending');
    await expect(canvas.getByRole('columnheader', { name: 'Amount' })).not.toHaveAttribute(
      'aria-sort',
    );
    await userEvent.click(canvas.getByRole('button', { name: 'Amount' }));
    await expect(args.onSort).toHaveBeenCalledWith('amount');
    await userEvent.click(canvas.getByRole('button', { name: 'Previous' }));
    await expect(args.onPage).not.toHaveBeenCalled();
    await userEvent.click(canvas.getByRole('button', { name: 'Next' }));
    await expect(args.onPage).toHaveBeenCalledWith(1);
  },
};
export const TransactionsSpanish: Story = {
  ...spanish,
  args: { ...co(list), sort: { by: 'date', dir: 'desc' } },
  play: async ({ canvasElement }) => {
    const table = await within(canvasElement).findByRole('table', {}, LOAD);
    await expect(within(table).getByRole('columnheader', { name: 'Monto' })).toBeVisible();
  },
};
export const TransactionsPhone: Story = {
  ...phone,
  args: us(list),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const [details] = await canvas.findAllByRole('button', { name: /^Details of / }, LOAD);
    if (!details) throw new Error('no details');
    await userEvent.click(details);
    await expect(details).toHaveAttribute('aria-expanded', 'true');
    await expect(canvas.getByText('On the statement')).toBeVisible();
  },
};
export const TransactionsLastPage: Story = {
  args: {
    answer: (() => {
      const answer = us(list).answer;
      const { view } = answer.result;
      if (view.kind !== 'list') throw new Error('not a list');
      const result = { ...answer.result, view: { ...view, page: 1, rows: view.rows.slice(0, 5) } };
      return { ...answer, result };
    })(),
  },
  play: async ({ canvasElement }) => {
    const next = await within(canvasElement).findByRole('button', { name: 'Next' }, LOAD);
    await expect(next).toHaveAttribute('aria-disabled', 'true');
  },
};
export const TransactionsNoSuchPage: Story = {
  args: {
    answer: (() => {
      const answer = us(list).answer;
      const { view } = answer.result;
      if (view.kind !== 'list') throw new Error('not a list');
      return { ...answer, result: { ...answer.result, view: { ...view, page: 40, rows: [] } } };
    })(),
  },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Go to the first page' }, LOAD),
    );
    await expect(args.onPage).toHaveBeenCalledWith(0);
  },
};
export const MoneyIn: Story = {
  args: us(list, { kinds: ['refund'] }),
  play: async ({ canvasElement }) => {
    const terms = within(canvasElement).getAllByRole('term');
    await expect(terms.map((term) => term.textContent)).toEqual(['Money in', 'Transactions']);
  },
};
