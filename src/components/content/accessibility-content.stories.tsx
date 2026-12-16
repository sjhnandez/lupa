import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, within } from 'storybook/test';

import { AccessibilityContent } from './accessibility-content';

const meta = {
  title: 'Content/Accessibility',
  component: AccessibilityContent,
  parameters: { nextjs: { navigation: { pathname: '/en/accessibility' } } },
} satisfies Meta<typeof AccessibilityContent>;

export default meta;
type Story = StoryObj<typeof meta>;

export const English: Story = {
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText(/Last reviewed on \w+ \d+, \d{4}/)).toBeVisible();
  },
};

export const Spanish: Story = {
  globals: { locale: 'es' },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText(/Última revisión: \d+ de/)).toBeVisible();
  },
};

export const Dark: Story = { globals: { theme: 'dark' } };
