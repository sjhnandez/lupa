import type { Locator, Page } from '@playwright/test';

/** Finding things on the explorer, in either language. On phones the filters are in a sheet. */

export const results = (page: Page) => page.getByRole('region', { name: /Results|Resultados/ });

/** The interpretation sentence. */
export const sentence = (page: Page) => results(page).getByRole('heading', { level: 2 });

/** A tile's value. Its change against the period before, if any, is the next `dd`. */
export const total = (page: Page, name: string) =>
  results(page).locator('dt', { hasText: name }).locator('xpath=following-sibling::dd[1]');

/** Runs `act` on the filters, opening and closing the phone's sheet around it if there is one. */
export async function inFilters(
  page: Page,
  act: (filters: Page | Locator) => Promise<void>,
): Promise<void> {
  const button = page.getByRole('button', { name: /^(Filters|Filtros) \(\d+\)$/ });
  if (!(await button.isVisible())) {
    await act(page);
    return;
  }
  await button.click();
  const sheet = page.getByRole('dialog', { name: /^(Filters|Filtros)$/ });
  await act(sheet);
  await sheet.getByRole('button', { name: /^(Show results|Ver resultados)$/ }).click();
}

/** The button of a filter that opens a panel, such as "Period This month". */
export const menu = (filters: Page | Locator, name: string) =>
  filters.getByRole('button', { name: new RegExp(`^${name} `) });

export const choosePeriod = (page: Page, name: string) =>
  inFilters(page, async (filters) => {
    await menu(filters, 'Period').click();
    await filters.getByRole('option', { name, exact: true }).click();
  });
