import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, userEvent, within } from 'storybook/test';

import { latestReport } from '@/server/latest-report';

import { comparison } from '../../../test/helpers/eval-report';

import { EvalsContent } from './evals-content';

/** The /evals page. The numbers of the comparison are made up (test/helpers/eval-report.ts). */
const meta = {
  title: 'Evals/Page',
  component: EvalsContent,
  args: { report: comparison },
  parameters: { nextjs: { navigation: { pathname: '/en/evals' } } },
} satisfies Meta<typeof EvalsContent>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Every model's failures, open. */
async function open(canvasElement: HTMLElement) {
  for (const summary of canvasElement.querySelectorAll('summary')) await userEvent.click(summary);
}

export const Comparison: Story = {
  play: async ({ canvasElement }) => {
    await open(canvasElement);
    await expect(
      within(canvasElement).getAllByText('Show me everything over a couple hundred')[0],
    ).toBeVisible();
  },
};

export const ComparisonInSpanish: Story = {
  globals: { locale: 'es' },
  play: async ({ canvasElement }) => {
    await open(canvasElement);
  },
};

export const OnAPhone: Story = {
  decorators: [
    (Story) => (
      <div style={{ width: 288 }}>
        <Story />
      </div>
    ),
  ],
  play: async ({ canvasElement }) => {
    await open(canvasElement);
  },
};

/** The bars as tables. */
export const AsTables: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    for (const toggle of canvas.getAllByRole('button', { name: 'Show as table' })) {
      await userEvent.click(toggle);
    }
    await expect(
      canvas.getByRole('region', { name: 'All questions, right every time' }),
    ).toBeVisible();
  },
};

/** What the page shows now. */
export const Latest: Story = { args: { report: latestReport() } };

/** Every note, and models that miss the rule. */
export const Unfinished: Story = {
  args: {
    report: {
      ...comparison,
      dirty: true,
      complete: false,
      everyCase: false,
      recommended: {
        parse: { model: 'claude-opus-5-5', qualifies: false },
        explain: { model: 'claude-opus-5-5', qualifies: false },
      },
    },
  },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getAllByText('Best, but misses the rule')[0]).toBeVisible();
  },
};
