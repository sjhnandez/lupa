import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, within } from 'storybook/test';

import { defaultSpec } from '@/core/default-spec';
import type { QuerySpec } from '@/core/spec';
import { DATASETS } from '@/data/catalog/datasets';

import { queryAnswer } from '../../../test/helpers/answers';

import { AnswerSummary } from './answer-summary';

const TODAY = '2026-11-18';
const opening = defaultSpec(TODAY);

const meta = {
  title: 'Explorer/AnswerSummary',
  component: AnswerSummary,
  args: { answer: queryAnswer('us', TODAY, 'en', opening), dataset: DATASETS.us },
} satisfies Meta<typeof AnswerSummary>;

export default meta;
type Story = StoryObj<typeof meta>;

export const English: Story = {};

export const Spanish: Story = {
  globals: { locale: 'es' },
  args: { answer: queryAnswer('co', TODAY, 'es', opening), dataset: DATASETS.co },
};

export const Dark: Story = { globals: { theme: 'dark' } };

export const Phone: Story = { globals: { viewport: { value: 'mobile1' } } };

const averages: QuerySpec = {
  v: 1,
  filters: { direction: 'out' },
  view: { kind: 'breakdown', metric: 'avg', by: 'merchant', limit: 5 },
};

/** Averages have no shares, and the groups past the limit are one row. */
export const WithoutShares: Story = {
  args: { answer: queryAnswer('us', TODAY, 'en', averages) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByRole('columnheader', { name: 'Share' })).toBeNull();
    await expect(canvas.getByRole('rowheader', { name: /^Other \(\d+\)$/ })).toBeVisible();
  },
};

export const Average: Story = {
  args: {
    answer: queryAnswer('us', TODAY, 'en', {
      v: 1,
      filters: { categories: { include: ['coffee'] }, direction: 'out' },
      view: { kind: 'total', metric: 'avg' },
    }),
  },
  play: async ({ canvasElement }) => {
    // The average itself, not only the sum beside it.
    const canvas = within(canvasElement);
    await expect(canvas.getByText(/^Average expense on Coffee/)).toBeVisible();
    await expect(canvas.getByText(/^\$\d\.\d\d$/)).toBeVisible();
  },
};

export const MoneyIn: Story = {
  args: {
    answer: queryAnswer('us', TODAY, 'en', {
      v: 1,
      filters: { kinds: ['refund'] },
      view: { kind: 'list' },
    }),
  },
  play: async ({ canvasElement }) => {
    const terms = within(canvasElement).getAllByRole('term');
    await expect(terms.map((term) => term.textContent)).toEqual(['Money in', 'Transactions']);
    await expect(within(canvasElement).getByText(/This view isn't drawn yet/)).toBeVisible();
  },
};

export const Empty: Story = {
  args: {
    answer: queryAnswer('us', TODAY, 'en', {
      ...opening,
      filters: { ...opening.filters, text: 'nothing like this' },
    }),
  },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText('No transactions match.')).toBeVisible();
  },
};
