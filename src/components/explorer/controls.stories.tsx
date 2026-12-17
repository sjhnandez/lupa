import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useLocale } from 'next-intl';
import { useState } from 'react';
import { expect, userEvent, waitFor, within } from 'storybook/test';

import { describeSpec } from '@/core/describe';
import type { QuerySpec } from '@/core/spec';
import { describeDataset } from '@/data/catalog';
import { DATASETS } from '@/data/catalog/datasets';
import { explorerCatalog } from '@/server/explorer-catalog';

import { FilterBar } from './filter-bar';
import { PERIOD_PRESETS } from './period-presets';
import { ViewBar } from './view-bar';

const client = new QueryClient();

/** The filters and the view's controls over a spec held in state, in place of the URL. */
function Controls({ start }: { start: QuerySpec }) {
  const locale = useLocale();
  const id = locale === 'es' ? 'co' : 'us';
  const [spec, setSpec] = useState(start);
  const [names, setNames] = useState<Record<string, string>>({});
  const ctx = { today: '2026-11-18', weekStart: DATASETS[id].weekStart };
  const catalog = explorerCatalog(id, locale);
  const { labels } = describeSpec(spec, locale, describeDataset(id));
  return (
    <QueryClientProvider client={client}>
      <div className="min-h-160 p-4">
        <FilterBar
          spec={spec}
          onChange={setSpec}
          dataset={DATASETS[id]}
          catalog={catalog}
          ctx={ctx}
          labels={labels}
          merchantNames={names}
          onMerchantNames={(more) => {
            setNames({ ...names, ...more });
          }}
        />
        <ViewBar
          spec={spec}
          onChange={setSpec}
          ctx={ctx}
          parents={new Set(catalog.categories.filter((c) => !c.parentId).map((c) => c.id))}
          comparedWith={labels.view}
        />
        {/* What the tabs point to. */}
        <div id="view-panel" role="tabpanel" aria-labelledby={`view-${spec.view.kind}`} />
      </div>
    </QueryClientProvider>
  );
}

const opening: QuerySpec = {
  v: 1,
  filters: { period: PERIOD_PRESETS.thisMonth, direction: 'out' },
  view: { kind: 'breakdown', metric: 'sum', by: 'parent_category' },
};

const meta = {
  title: 'Explorer/Controls',
  component: Controls,
  args: { start: opening },
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof Controls>;

export default meta;
type Story = StoryObj<typeof meta>;

export const English: Story = {};
export const Spanish: Story = { globals: { locale: 'es' } };
export const Dark: Story = { globals: { theme: 'dark' } };

/** Everything a link or, later, a question can set. */
export const ManyFilters: Story = {
  args: {
    start: {
      v: 1,
      filters: {
        period: { type: 'range', from: '2026-08-01' },
        categories: { include: ['groceries', 'coffee', 'bars'], exclude: ['rent'] },
        accounts: ['us_checking', 'us_credit'],
        amount: { min: 25, max: 100 },
        weekdays: ['sat', 'sun'],
        kinds: ['purchase'],
        text: 'TST',
      },
      view: { kind: 'compare', metric: 'avg', with: PERIOD_PRESETS.lastMonth, by: 'merchant' },
    },
  },
};

const openMenu =
  (name: string, inside: 'listbox' | 'combobox' | 'textbox'): NonNullable<Story['play']> =>
  async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: new RegExp(`^${name} `) }));
    const panel = within(await canvas.findByRole('dialog', { name }, { timeout: 5000 }));
    await waitFor(() => expect(panel.getAllByRole(inside)[0]).toHaveFocus(), { timeout: 5000 });
  };

export const PeriodOpen: Story = { play: openMenu('Period', 'listbox') };
export const PeriodOpenDark: Story = {
  globals: { theme: 'dark' },
  play: openMenu('Period', 'listbox'),
};
export const CategoryOpen: Story = {
  args: { start: { ...opening, filters: { categories: { include: ['coffee', 'housing'] } } } },
  play: openMenu('Category', 'combobox'),
};
export const CategoryOpenDark: Story = {
  ...CategoryOpen,
  globals: { theme: 'dark' },
};
export const MerchantOpen: Story = { play: openMenu('Merchant', 'combobox') };
export const AmountWrong: Story = {
  play: async (context) => {
    await openMenu('Amount', 'textbox')(context);
    await userEvent.keyboard('abc{Enter}');
    await expect(within(context.canvasElement).getByRole('alert')).toBeVisible();
  },
};

export const PhoneSheet: Story = {
  globals: { viewport: { value: 'mobile1' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Filters (2)' }));
    const sheet = await canvas.findByRole('dialog', { name: 'Filters' }, { timeout: 5000 });
    await expect(within(sheet).getByRole('combobox', { name: 'Account' })).toBeVisible();
  },
};
