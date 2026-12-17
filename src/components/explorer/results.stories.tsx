import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, fn, userEvent, within } from 'storybook/test';

import { defaultSpec } from '@/core/default-spec';
import { DATASETS } from '@/data/catalog/datasets';

import { queryAnswer } from '../../../test/helpers/answers';

import { Results } from './results';

const TODAY = '2026-11-18';
const opening = defaultSpec(TODAY);
const nothing = { ...opening, filters: { ...opening.filters, text: 'nothing like this' } };
const spanishDark = { globals: { locale: 'es', theme: 'dark' } };

/** Every state of the results that isn't an answer to look at (plan 4.6, 7.11). */
const meta = {
  title: 'Explorer/Results',
  component: Results,
  args: {
    answer: queryAnswer('us', TODAY, 'en', opening),
    dataset: DATASETS.us,
    hasFailed: false,
    isPending: false,
    wayOut: null,
    sort: null,
    onRetry: fn(),
    onSort: fn(),
    onPage: fn(),
  },
} satisfies Meta<typeof Results>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Only when there is nothing to show meanwhile. */
export const Loading: Story = {
  args: { answer: undefined },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText('Loading…')).toBeVisible();
  },
};

/** The answer before stays, dimmed, while the next one loads. */
export const Refreshing: Story = {
  args: { isPending: true },
  // Dimmed to 60% (plan 7.11), secondary text is under 4.5:1. docs/accessibility.md has the exception.
  parameters: { a11y: { options: { rules: { 'color-contrast': { enabled: false } } } } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('figure')).toBeInTheDocument();
    await expect(canvas.queryByText('Loading…')).toBeNull();
  },
};

export const Failed: Story = {
  args: { answer: undefined, hasFailed: true },
  play: async ({ canvasElement, args }) => {
    const alert = within(within(canvasElement).getByRole('alert'));
    await expect(alert.getByText("The results didn't load.")).toBeVisible();
    await userEvent.click(alert.getByRole('button', { name: 'Try again' }));
    await expect(args.onRetry).toHaveBeenCalledOnce();
  },
};
export const FailedSpanishDark: Story = {
  ...spanishDark,
  args: { answer: undefined, hasFailed: true },
};

const widen = { kind: 'widen', go: fn() } as const;
export const Empty: Story = {
  args: { answer: queryAnswer('us', TODAY, 'en', nothing), wayOut: widen },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('No transactions match.')).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: 'Widen the date range' }));
    await expect(widen.go).toHaveBeenCalledOnce();
  },
};
export const EmptySpanishDark: Story = {
  ...spanishDark,
  args: {
    answer: queryAnswer('co', TODAY, 'es', nothing),
    dataset: DATASETS.co,
    wayOut: widen,
  },
};

/** All dates are covered, so the dates aren't why. */
export const EmptyAcrossAllDates: Story = {
  args: {
    answer: queryAnswer('us', TODAY, 'en', { ...nothing, filters: { text: 'nothing like this' } }),
    wayOut: { kind: 'clear', go: fn() },
  },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('button', { name: 'Clear filters' }),
    ).toBeVisible();
  },
};
