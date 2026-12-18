/**
 * The keys that move within a widget or choose in it. Held with Alt, Ctrl, Meta or Shift they belong
 * to the browser or the system (Alt and the left arrow go back), so a widget leaves them alone.
 * Enter and Escape aren't here: they do the same with a modifier (Shift and Enter still choose).
 */
export const PLAIN_KEYS = [
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  'Home',
  'End',
  'PageUp',
  'PageDown',
  ' ',
] as const;
export type PlainKey = (typeof PLAIN_KEYS)[number];

/** What `keyAction` reads: React's keyboard events and the DOM's both have it. */
type KeyPress = Pick<KeyboardEvent, 'key' | 'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey'>;

const isPlainKey = (key: string): key is PlainKey => PLAIN_KEYS.some((each) => each === key);

/**
 * What a widget does for a key pressed alone: the entry of `actions` for it, or undefined for a key
 * it doesn't list and for any key held with Alt, Ctrl, Meta or Shift. Every handler of arrows, Home,
 * End, Page Up, Page Down and Space reads them here; lint refuses comparing `event.key` with them.
 */
export function keyAction<T>(
  event: KeyPress,
  actions: Partial<Record<PlainKey, T>>,
): T | undefined {
  const { key, altKey, ctrlKey, metaKey, shiftKey } = event;
  if (altKey || ctrlKey || metaKey || shiftKey || !isPlainKey(key)) return undefined;
  return actions[key];
}
