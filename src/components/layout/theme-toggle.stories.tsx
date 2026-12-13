import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, userEvent, within } from 'storybook/test';

import { ThemeToggle } from './theme-toggle';

const meta = {
  title: 'Layout/ThemeToggle',
  component: ThemeToggle,
  beforeEach: () => {
    localStorage.removeItem('lupa-theme');
  },
} satisfies Meta<typeof ThemeToggle>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Toggles: Story = {
  play: async ({ canvasElement }) => {
    const button = within(canvasElement).getByRole('button');
    const before = button.getAttribute('aria-label');
    await userEvent.click(button);
    await expect(button.getAttribute('aria-label')).not.toBe(before);
  },
};

export const Spanish: Story = {
  globals: { locale: 'es' },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('button')).toHaveAccessibleName(/Cambiar al tema/);
  },
};
