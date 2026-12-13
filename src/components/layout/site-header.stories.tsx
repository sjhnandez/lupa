import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, within } from 'storybook/test';

import { SiteHeader } from './site-header';

const meta = {
  title: 'Layout/SiteHeader',
  component: SiteHeader,
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof SiteHeader>;

export default meta;
type Story = StoryObj<typeof meta>;

export const English: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('navigation', { name: 'Main' })).toBeVisible();
    await expect(canvas.getByText('Synthetic data. Not a real person or bank.')).toBeVisible();
    await expect(canvas.getByRole('link', { name: /EN · English/ })).toHaveAttribute(
      'aria-current',
      'true',
    );
  },
};

export const Spanish: Story = {
  globals: { locale: 'es' },
  parameters: { nextjs: { navigation: { pathname: '/es' } } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('navigation', { name: 'Principal' })).toBeVisible();
    await expect(canvas.getByRole('link', { name: 'Cómo funciona' })).toBeVisible();
  },
};

export const Dark: Story = {
  globals: { theme: 'dark' },
};

export const CurrentPage: Story = {
  parameters: { nextjs: { navigation: { pathname: '/en/about' } } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('link', { name: 'How it works' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  },
};
