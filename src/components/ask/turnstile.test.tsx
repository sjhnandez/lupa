import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Turnstile, WidgetOptions } from './turnstile';

/** Cloudflare's script never loads here (plan 10.1): the tests stand in for it. */
let botToken: typeof import('./turnstile').botToken;
let SCRIPT_TIMEOUT_MS: number;

const container = document.createElement('div');
const scripts = () => document.head.querySelectorAll<HTMLScriptElement>('script');
const render = vi.fn<Turnstile['render']>();
const remove = vi.fn<Turnstile['remove']>();
const options = (): WidgetOptions => {
  const last = render.mock.lastCall?.[1];
  if (!last) throw new Error('no widget');
  return last;
};
const onInteractive = vi.fn<(isWaiting: boolean) => void>();
const ask = (signal = new AbortController().signal) =>
  botToken(container, { locale: 'es', signal, onInteractive });

const scriptLoads = () => {
  window.turnstile = { render, remove };
  scripts()[0]?.onload?.(new Event('load'));
};

beforeEach(async () => {
  // The module remembers the script it has loaded.
  vi.resetModules();
  ({ botToken, SCRIPT_TIMEOUT_MS } = await import('./turnstile'));
  render.mockReset().mockReturnValue('widget-1');
  remove.mockReset();
  onInteractive.mockReset();
});
afterEach(() => {
  delete window.turnstile;
  for (const script of scripts()) script.remove();
  delete document.documentElement.dataset.theme;
  vi.useRealTimers();
});

describe('botToken', () => {
  it('loads the script once, and makes a new widget for each token', async () => {
    const first = ask();
    const second = ask();
    expect(scripts()).toHaveLength(1);
    expect(scripts()[0]?.src).toBe(
      'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit',
    );
    scriptLoads();
    await vi.waitFor(() => {
      expect(render).toHaveBeenCalledTimes(2);
    });
    render.mock.calls.forEach(([, { callback }], index) => {
      callback(`token-${String(index)}`);
    });
    expect(await Promise.all([first, second])).toEqual(['token-0', 'token-1']);
    expect(remove).toHaveBeenCalledTimes(2);
  });

  it("speaks the page's language, in its theme, and shows only if it must", async () => {
    document.documentElement.dataset.theme = 'dark';
    window.turnstile = { render, remove };
    const token = ask();
    await vi.waitFor(() => {
      expect(render).toHaveBeenCalled();
    });
    expect(options()).toMatchObject({
      language: 'es',
      theme: 'dark',
      appearance: 'interaction-only',
    });
    options().callback('a-token');
    await token;
  });

  it('says when it starts and stops waiting for the visitor', async () => {
    window.turnstile = { render, remove };
    const token = ask();
    await vi.waitFor(() => {
      expect(render).toHaveBeenCalled();
    });
    expect(onInteractive).not.toHaveBeenCalled();
    options()['before-interactive-callback']();
    expect(onInteractive).toHaveBeenLastCalledWith(true);
    options()['after-interactive-callback']();
    expect(onInteractive).toHaveBeenLastCalledWith(false);
    options().callback('a-token');
    expect(await token).toBe('a-token');
    expect(onInteractive).toHaveBeenCalledTimes(2);
  });

  it('stops waiting for the visitor when it fails meanwhile', async () => {
    window.turnstile = { render, remove };
    const token = ask();
    await vi.waitFor(() => {
      expect(render).toHaveBeenCalled();
    });
    options()['before-interactive-callback']();
    options()['error-callback']();
    expect(await token).toBeUndefined();
    expect(onInteractive.mock.calls).toEqual([[true], [false]]);
  });

  describe('the focus', () => {
    const box = document.createElement('input');
    const other = document.createElement('input');
    const checkbox = document.createElement('button');
    beforeEach(() => {
      document.body.append(box, container, other);
      window.turnstile = { render, remove };
      render.mockImplementation((place) => {
        place.append(checkbox);
        return 'widget-1';
      });
      remove.mockImplementation(() => {
        checkbox.remove();
      });
    });
    afterEach(() => {
      for (const element of [box, container, other]) element.remove();
    });

    it.each([
      ['goes back to where it was once the box it is in goes away', checkbox, box],
      ['stays where the visitor put it', other, other],
    ])('%s', async (_, goesTo, endsOn) => {
      box.focus();
      const token = ask();
      await vi.waitFor(() => {
        expect(render).toHaveBeenCalled();
      });
      goesTo.focus();
      expect(document.activeElement).toBe(goesTo);
      options().callback('a-token');
      await token;
      expect(document.activeElement).toBe(endsOn);
    });
  });

  it.each(['error-callback', 'unsupported-callback'] as const)(
    'has no token after %s, and cleans up',
    async (name) => {
      window.turnstile = { render, remove };
      const token = ask();
      await vi.waitFor(() => {
        expect(render).toHaveBeenCalled();
      });
      options()[name]();
      expect(await token).toBeUndefined();
      expect(remove).toHaveBeenCalledWith('widget-1');
    },
  );

  it('goes on without a script that is blocked, and tries again the next time', async () => {
    const blocked = ask();
    scripts()[0]?.onerror?.(new Event('error'));
    expect(await blocked).toBeUndefined();
    expect(scripts()).toHaveLength(0);
    void ask();
    expect(scripts()).toHaveLength(1);
  });

  it('goes on without a token when Cloudflare throws, as it does on a bad key', async () => {
    window.turnstile = { render, remove };
    render.mockImplementation(() => {
      throw new Error('[Cloudflare Turnstile] Invalid sitekey');
    });
    expect(await ask()).toBeUndefined();
    expect(remove).not.toHaveBeenCalled();
  });

  it("doesn't wait for ever for the script", async () => {
    vi.useFakeTimers();
    const hanging = ask();
    await vi.advanceTimersByTimeAsync(SCRIPT_TIMEOUT_MS);
    expect(await hanging).toBeUndefined();
  });

  it('stops when the question is taken back', async () => {
    window.turnstile = { render, remove };
    const controller = new AbortController();
    const token = ask(controller.signal);
    await vi.waitFor(() => {
      expect(render).toHaveBeenCalled();
    });
    controller.abort();
    await expect(token).rejects.toThrow(/abort/i);
    expect(remove).toHaveBeenCalledWith('widget-1');
  });
});
