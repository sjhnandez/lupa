import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import { AboutContent } from './about-content';

const meta = {
  title: 'Content/About',
  component: AboutContent,
  parameters: { nextjs: { navigation: { pathname: '/en/about' } } },
} satisfies Meta<typeof AboutContent>;

export default meta;
type Story = StoryObj<typeof meta>;

export const English: Story = {};

export const Spanish: Story = { globals: { locale: 'es' } };

export const Dark: Story = { globals: { theme: 'dark' } };
