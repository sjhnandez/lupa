import { act, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { renderWithIntl } from '../../../test/render';

import { THEME_STORAGE_KEY, themeInitScript } from './theme';
import { ThemeToggle } from './theme-toggle';

const root = document.documentElement;

/** Runs the same inline script the layout puts in <head>, as the browser would before paint. */
function runInitScript(): void {
  // eslint-disable-next-line @typescript-eslint/no-implied-eval -- executes the real inline script under test
  const init = new Function(themeInitScript) as () => void;
  init();
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('ThemeToggle', () => {
  it('follows a light system theme and offers dark', () => {
    renderWithIntl(<ThemeToggle />);
    expect(screen.getByRole('button', { name: 'Switch to dark theme' })).toBeInTheDocument();
    expect(root.dataset.theme).toBeUndefined();
  });

  it('stores an explicit dark choice and then offers light', async () => {
    renderWithIntl(<ThemeToggle />);
    await userEvent.click(screen.getByRole('button', { name: 'Switch to dark theme' }));

    expect(root.dataset.theme).toBe('dark');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    expect(screen.getByRole('button', { name: 'Switch to light theme' })).toBeInTheDocument();
  });

  it('goes back to following the system when the choice matches it', async () => {
    renderWithIntl(<ThemeToggle />);
    await userEvent.click(screen.getByRole('button', { name: 'Switch to dark theme' }));
    await userEvent.click(screen.getByRole('button', { name: 'Switch to light theme' }));

    expect(root.dataset.theme).toBeUndefined();
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBeNull();
  });

  it('starts from a dark system theme and can store light', async () => {
    window.__setSystemDark(true);
    renderWithIntl(<ThemeToggle />);
    await userEvent.click(screen.getByRole('button', { name: 'Switch to light theme' }));

    expect(root.dataset.theme).toBe('light');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
  });

  it('applies a choice stored on an earlier visit through the init script', () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'dark');
    runInitScript();
    expect(root.dataset.theme).toBe('dark');
    renderWithIntl(<ThemeToggle />);
    expect(screen.getByRole('button', { name: 'Switch to light theme' })).toBeInTheDocument();
  });

  it('ignores a stored value that is not a theme', () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'sepia');
    runInitScript();
    expect(root.dataset.theme).toBeUndefined();
  });

  it('keeps toggling both ways when storage is unavailable', async () => {
    const blocked = () => {
      throw new DOMException('The operation is insecure.', 'SecurityError');
    };
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(blocked);
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(blocked);
    renderWithIntl(<ThemeToggle />);

    await userEvent.click(screen.getByRole('button', { name: 'Switch to dark theme' }));
    expect(root.dataset.theme).toBe('dark');
    await userEvent.click(screen.getByRole('button', { name: 'Switch to light theme' }));
    expect(root.dataset.theme).toBeUndefined();
    expect(screen.getByRole('button', { name: 'Switch to dark theme' })).toBeInTheDocument();
  });

  it('updates when the system theme changes and nothing was chosen', () => {
    renderWithIntl(<ThemeToggle />);
    act(() => {
      window.__setSystemDark(true);
    });
    expect(screen.getByRole('button', { name: 'Switch to light theme' })).toBeInTheDocument();
  });

  it('is labelled in Spanish', () => {
    renderWithIntl(<ThemeToggle />, { locale: 'es' });
    expect(screen.getByRole('button', { name: 'Cambiar al tema oscuro' })).toBeInTheDocument();
  });
});
