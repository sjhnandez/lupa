import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, within } from 'storybook/test';

import { DatasetSwitch } from './dataset-switch';

const meta = {
  title: 'Layout/DatasetSwitch',
  component: DatasetSwitch,
} satisfies Meta<typeof DatasetSwitch>;

export default meta;
type Story = StoryObj<typeof meta>;

const expectCurrent = async (canvasElement: HTMLElement, list: string, name: string) => {
  const links = within(within(canvasElement).getByRole('list', { name: list })).getAllByRole(
    'link',
  );
  const current = links.filter((link) => link.getAttribute('aria-current') === 'true');
  await expect(current.map((link) => link.textContent)).toEqual([name]);
};

export const EnglishDefault: Story = {
  play: ({ canvasElement }) => expectCurrent(canvasElement, 'Data', 'Austin · USD'),
};

export const SpanishDefault: Story = {
  globals: { locale: 'es' },
  play: ({ canvasElement }) => expectCurrent(canvasElement, 'Datos', 'Barranquilla · COP'),
};

export const Chosen: Story = {
  parameters: { nextjs: { navigation: { pathname: '/en/about', query: { ds: 'co', s: 'abc' } } } },
  play: async ({ canvasElement }) => {
    await expectCurrent(canvasElement, 'Data', 'Barranquilla · COP');
    // From any page, both lead to the explorer. Only the one on screen keeps its query.
    const links = within(canvasElement).getAllByRole('link');
    await expect(links.map((link) => link.getAttribute('href'))).toEqual([
      '/en?ds=us',
      '/en?ds=co&s=abc',
    ]);
  },
};

export const Dark: Story = { globals: { theme: 'dark' } };
