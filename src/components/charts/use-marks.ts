import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';

/**
 * The marks of a chart as one tab stop (plan 7.12): the arrow keys, Home and End move between them, and
 * the one with the focus or under the pointer shows its tooltip. Escape hides it, or a touch elsewhere.
 *
 * Only marks near the current one need to be in the page: the focus follows once React has drawn it.
 */
export function useMarks(count: number, start: number) {
  const [stop, setStop] = useState(start);
  const [shown, setShown] = useState<number | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const moved = useRef(false);
  // A new answer can have fewer marks.
  const current = Math.max(0, Math.min(stop, count - 1));

  useEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    root.current?.querySelector<HTMLElement>(`[data-mark="${current}"]`)?.focus();
  }, [current]);

  useEffect(() => {
    if (shown === null) return;
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') setShown(null);
    };
    // A finger has no way to leave a mark, so touching anything else does it.
    const onPress = ({ target }: Event) => {
      if (target instanceof Node && !root.current?.contains(target)) setShown(null);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPress);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPress);
    };
  }, [shown]);

  const onKeyDown = (event: KeyboardEvent) => {
    const to = {
      ArrowRight: current + 1,
      ArrowDown: current + 1,
      ArrowLeft: current - 1,
      ArrowUp: current - 1,
      Home: 0,
      End: count - 1,
    }[event.key];
    // Alt and the left arrow is the browser's Back.
    const { altKey, ctrlKey, metaKey, shiftKey } = event;
    if (to === undefined || altKey || ctrlKey || metaKey || shiftKey) return;
    event.preventDefault();
    if (to < 0 || to >= count || to === current) return;
    moved.current = true;
    setStop(to);
  };

  // A finger leaves as it lifts, so only a mouse hides, and the keyboard's mark gets its tooltip back.
  const leave = (event: PointerEvent) => {
    if (event.pointerType !== 'mouse') return;
    setShown(root.current?.querySelector('[data-mark]:focus-visible') ? current : null);
  };

  return {
    root,
    current,
    shown: shown !== null && shown < count ? shown : null,
    show: setShown,
    leave,
    /** For the element that takes the focus. */
    mark: (index: number) => ({
      'data-mark': index,
      tabIndex: index === current ? 0 : -1,
      onKeyDown,
      onFocus: () => {
        setStop(index);
        setShown(index);
      },
      onBlur: () => {
        setShown(null);
      },
    }),
    /** For the area that reacts to the pointer, which has the tooltip in it (WCAG 1.4.13). */
    area: (index: number) => ({
      onPointerEnter: () => {
        setShown(index);
      },
      onPointerLeave: leave,
    }),
  };
}
