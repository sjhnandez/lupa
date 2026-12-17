import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { lazy } from 'react';
import { expect, within } from 'storybook/test';

import { LoadBoundary } from './load-boundary';

const Never = lazy(() => new Promise<{ default: () => null }>(() => undefined));

/** A part of the page whose file is on its way, or didn't come. */
const meta = { title: 'Explorer/LoadBoundary', component: LoadBoundary } satisfies Meta<
  typeof LoadBoundary
>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Loading: Story = {
  args: { children: <Never /> },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText('Loading…')).toBeVisible();
  },
};

const failed = (): Story['args'] => {
  const Gone = lazy(() => Promise.reject<{ default: () => null }>(new Error('gone')));
  return { children: <Gone /> };
};
export const Failed: Story = {
  args: failed(),
  play: async ({ canvasElement }) => {
    const alert = within(await within(canvasElement).findByRole('alert'));
    await expect(alert.getByRole('button', { name: 'Reload the page' })).toBeVisible();
  },
};
export const FailedSpanish: Story = {
  globals: { locale: 'es' },
  args: failed(),
  play: async ({ canvasElement }) => {
    const alert = within(await within(canvasElement).findByRole('alert'));
    await expect(alert.getByRole('button', { name: 'Recargar la página' })).toBeVisible();
  },
};
