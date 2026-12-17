import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import { PageIntro } from './page-intro';

const meta = {
  title: 'Layout/PageIntro',
  component: PageIntro,
  args: {
    title: 'Explore your spending',
    intro: 'The explorer is on its way: filters, a table, charts and questions in plain language.',
  },
} satisfies Meta<typeof PageIntro>;

export default meta;
type Story = StoryObj<typeof meta>;

export const English: Story = {};

export const Spanish: Story = {
  globals: { locale: 'es' },
  args: {
    title: 'Explora tus gastos',
    intro: 'Filtra tus movimientos y míralos de distintas maneras.',
  },
};
