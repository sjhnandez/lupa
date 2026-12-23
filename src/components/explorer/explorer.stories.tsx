import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, within } from 'storybook/test';

import { openedExplorer as opened, withRoutes } from '../../../test/helpers/explorer-story';

import { Explorer } from './explorer';

/** The whole explorer, as the server first answers it. */
const meta = {
  title: 'Explorer/Explorer',
  component: Explorer,
  args: opened('us', 'en'),
  parameters: { layout: 'padded' },
  // An answer older than a minute is asked for again, from the data. e2e/journeys.spec.ts uses the controls.
  beforeEach: withRoutes(),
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
export const Spanish: Story = { globals: { locale: 'es' }, args: opened('co', 'es') };
export const Phone: Story = { globals: { viewport: { value: 'mobile1' } } };
export const PhoneSpanish: Story = {
  globals: { locale: 'es', viewport: { value: 'mobile1' } },
  args: opened('co', 'es'),
};
