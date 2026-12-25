import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, within } from 'storybook/test';

import { SiteFooter } from './site-footer';

const meta = {
  title: 'Layout/SiteFooter',
  component: SiteFooter,
  args: { version: '0.1.0' },
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof SiteFooter>;

export default meta;
type Story = StoryObj<typeof meta>;

export const English: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByText(/can go to DeepSeek.* Lupa keeps them for 30 days/),
    ).toBeVisible();
    await expect(canvas.getByRole('link', { name: 'Version 0.1.0' })).toBeVisible();
    await expect(canvas.getByRole('link', { name: 'Accessibility' })).toHaveAttribute(
      'href',
      '/en/accessibility',
    );
  },
};

export const Spanish: Story = {
  globals: { locale: 'es' },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(/pueden ir a DeepSeek.* Lupa las guarda 30 días/),
    ).toBeVisible();
  },
};
