import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, userEvent, within } from 'storybook/test';

import { exampleUsage, noUsage } from '../../../test/helpers/usage';

import { StatsContent } from './stats-content';

/** The /stats page. Its numbers are made up (test/helpers/usage.ts). */
const meta = {
  title: 'Stats/Page',
  component: StatsContent,
  args: { usage: exampleUsage },
  parameters: { nextjs: { navigation: { pathname: '/en/stats' } } },
} satisfies Meta<typeof StatsContent>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Usage: Story = {};

export const UsageInSpanish: Story = { globals: { locale: 'es' } };

export const OnAPhone: Story = {
  decorators: [
    (Story) => (
      <div style={{ width: 288 }}>
        <Story />
      </div>
    ),
  ],
};

/** The last day of each chart, as the pointer or the keyboard shows it. */
export const WithATooltip: Story = {
  play: async ({ canvasElement }) => {
    const mark = within(canvasElement).getByRole('img', {
      name: /^Nov 18 \(today, so far\): half took up to/,
    });
    mark.focus();
    await expect(await within(canvasElement).findByText('today, so far')).toBeVisible();
  },
};

export const AsTables: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    for (const toggle of canvas.getAllByRole('button', { name: 'Show as table' })) {
      await userEvent.click(toggle);
    }
    await expect(canvas.getByRole('group', { name: 'Time to a new answer' })).toBeVisible();
  },
};

export const RunningLow: Story = {
  args: {
    usage: { ...exampleUsage, budget: { ...exampleUsage.budget, usedUsd: 4.1, state: 'low' } },
  },
};

export const UsedUp: Story = {
  args: {
    usage: {
      ...exampleUsage,
      budget: { ...exampleUsage.budget, usedUsd: 4.98, state: 'month_exhausted' },
    },
  },
};

/** Before the first question. */
export const Nothing: Story = { args: { usage: noUsage } };

/** Only examples so far: no new answers, so no latency. */
export const OnlyExamples: Story = {
  args: {
    usage: {
      ...noUsage,
      days: noUsage.days.map((day, i) => (i === 29 ? { ...day, recorded: 1 } : day)),
      questions: { live: 0, cache: 0, recorded: 1, unanswered: 0, total: 1 },
      results: [{ code: 'query', questions: 1, explanations: 0 }],
    },
  },
};

export const Unreadable: Story = { args: { usage: null } };
