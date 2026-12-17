import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, userEvent, within } from 'storybook/test';

import { defaultSpec } from '@/core/default-spec';
import { decodeSpecText } from '@/core/encode';
import type { QuerySpec } from '@/core/spec';
import { explorerCatalog } from '@/server/explorer-catalog';

import { queryAnswer } from '../../../test/helpers/answers';

import { Explorer } from './explorer';

const TODAY = '2026-11-18';
const opening = defaultSpec(TODAY);

const opened = (datasetId: 'us' | 'co', locale: 'en' | 'es') => ({
  defaultSpec: opening,
  today: TODAY,
  catalog: explorerCatalog(datasetId, locale),
  initial: {
    request: { datasetId, spec: opening, locale, page: 0 },
    answer: queryAnswer(datasetId, TODAY, locale, opening),
    answeredAt: Date.now(),
  },
});

/** The whole explorer, as the server first answers it. */
const meta = {
  title: 'Explorer/Explorer',
  component: Explorer,
  args: opened('us', 'en'),
  parameters: { layout: 'padded' },
  // Answers the filters and the views too, so the story can be used and not only looked at.
  beforeEach: () => {
    const { fetch } = globalThis;
    globalThis.fetch = (input) => {
      const { pathname, searchParams: query } = new URL(input as string, window.location.href);
      if (pathname !== '/api/query') return Promise.resolve(Response.json({ merchants: [] }));
      const spec = decodeSpecText(query.get('s') ?? '');
      if (!spec.ok) return Promise.resolve(new Response(null, { status: 400 }));
      const [ds, locale] = [query.get('ds'), query.get('locale')] as ['us' | 'co', 'en' | 'es'];
      return Promise.resolve(
        Response.json(queryAnswer(ds, TODAY, locale, spec.value as QuerySpec)),
      );
    };
    return () => {
      globalThis.fetch = fetch;
    };
  },
} satisfies Meta<typeof Explorer>;

export default meta;
type Story = StoryObj<typeof meta>;

export const English: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('tab', { name: 'Breakdown' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await expect(canvas.getByRole('figure', { name: 'Breakdown by category' })).toBeVisible();
    // Nothing to announce yet, but the region is there for the next answer.
    await expect(canvas.getAllByRole('status').length).toBeGreaterThan(0);
  },
};
export const AnotherView: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('tab', { name: 'Trend' }));
    await expect(
      await canvas.findByRole('figure', { name: 'Trend by day' }, { timeout: 5000 }),
    ).toBeVisible();
  },
};
export const Spanish: Story = { globals: { locale: 'es' }, args: opened('co', 'es') };
export const Phone: Story = { globals: { viewport: { value: 'mobile1' } } };
export const PhoneSpanish: Story = {
  globals: { locale: 'es', viewport: { value: 'mobile1' } },
  args: opened('co', 'es'),
};
