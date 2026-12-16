import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, fn, userEvent, within } from 'storybook/test';

import { PERIOD_PRESETS } from './period-presets';
import { PeriodSelect } from './period-select';

const meta = {
  title: 'Explorer/PeriodSelect',
  component: PeriodSelect,
  args: { period: PERIOD_PRESETS.thisMonth, label: 'This month', onChange: fn() },
} satisfies Meta<typeof PeriodSelect>;

export default meta;
type Story = StoryObj<typeof meta>;

export const English: Story = {
  play: async ({ canvasElement, args }) => {
    const select = within(canvasElement).getByRole('combobox', { name: 'Period' });
    await userEvent.selectOptions(select, 'Last 90 days');
    await expect(args.onChange).toHaveBeenCalledWith(PERIOD_PRESETS.last90Days);
  },
};

export const Spanish: Story = { globals: { locale: 'es' } };

export const Dark: Story = { globals: { theme: 'dark' } };

/** A period from a link that isn't a preset keeps its own name. */
export const NotAPreset: Story = {
  args: { period: { type: 'range', from: '2026-08-01' }, label: 'Since Aug 1, 2026' },
  play: async ({ canvasElement }) => {
    const select = within(canvasElement).getByRole('combobox', { name: 'Period' });
    await expect(select).toHaveDisplayValue('Since Aug 1, 2026');
  },
};
