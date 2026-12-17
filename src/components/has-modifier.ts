import type { KeyboardEvent } from 'react';

/**
 * Whether a key comes with another, and so belongs to the browser or the system: Alt and the left arrow
 * go back. Every component that handles arrow keys checks it first.
 */
export const hasModifier = ({ altKey, ctrlKey, metaKey, shiftKey }: KeyboardEvent): boolean =>
  altKey || ctrlKey || metaKey || shiftKey;
