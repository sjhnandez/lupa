import { describe, expect, it } from 'vitest';

import { keyAction, PLAIN_KEYS } from './keys';

const press = (
  key: string,
  held: Partial<Record<'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey', boolean>> = {},
) => ({
  key,
  altKey: false,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  ...held,
});

describe('keyAction', () => {
  it.each(PLAIN_KEYS)('gives the action for %j pressed alone', (key) => {
    expect(keyAction(press(key), { [key]: 'moved' })).toBe('moved');
  });

  it.each(['altKey', 'ctrlKey', 'metaKey', 'shiftKey'] as const)(
    'leaves every key held with %s to the browser',
    (modifier) => {
      for (const key of PLAIN_KEYS) {
        expect(keyAction(press(key, { [modifier]: true }), { [key]: 'moved' })).toBeUndefined();
      }
    },
  );

  it('gives nothing for a key the widget does not list', () => {
    expect(keyAction(press('ArrowUp'), { ArrowDown: 1 })).toBeUndefined();
  });

  it('gives nothing for keys that are not its own, such as Enter or a letter', () => {
    expect(keyAction(press('Enter'), { ' ': 1 })).toBeUndefined();
    expect(keyAction(press('a'), { ' ': 1 })).toBeUndefined();
  });

  it('keeps an action that is 0, as Home is', () => {
    expect(keyAction(press('Home'), { Home: 0 })).toBe(0);
  });
});
