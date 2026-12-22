'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';

import type { Markable } from '@/core/ai-marks';

import { Mark, useMark } from './ai-mark';
import { buttonClass, controlClass, fieldLabelClass } from './field';
import { usePanels } from './use-panels';

type Panels = typeof import('./filter-panels');

/** Keeps a panel near the right edge inside the window. */
function keepInside(panel: HTMLDivElement | null) {
  if (!panel) return;
  const over = panel.getBoundingClientRect().right - (document.documentElement.clientWidth - 16);
  if (over > 0) panel.style.transform = `translateX(-${over}px)`;
}

/**
 * A filter that opens a panel: its label, its current value on a button, and the panel below. Escape,
 * a click elsewhere or tabbing away closes it, and Escape returns the focus to the button.
 */
export function FilterMenu({
  label,
  value,
  inline,
  part,
  children,
}: {
  label: string;
  value: string;
  /** In the phone's sheet the panel pushes the rest down instead of covering it. */
  inline: boolean;
  /** Which part of the query it holds, to mark it when the AI set it. */
  part: Markable;
  children: (panels: Panels, close: () => void) => ReactNode;
}) {
  const id = useId();
  const { marked, describedBy } = useMark(part);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  // Dismissed: closed from inside, so the focus goes back to the button.
  const [state, setState] = useState<'closed' | 'open' | 'dismissed'>('closed');
  const open = state === 'open';
  const { panels, load } = usePanels();
  const close = () => {
    setState('dismissed');
  };

  useEffect(() => {
    if (state === 'dismissed') button.current?.focus();
    if (state !== 'open') return;

    const isOutside = (event: Event) => !root.current?.contains(event.target as Node);
    const onLeave = (event: Event) => {
      if (isOutside(event)) setState('closed');
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || isOutside(event)) return;
      event.preventDefault(); // or the phone's sheet would close as well
      setState('dismissed');
    };
    document.addEventListener('pointerdown', onLeave);
    document.addEventListener('focusin', onLeave);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onLeave);
      document.removeEventListener('focusin', onLeave);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [state]);

  return (
    <div ref={root} className="relative flex max-w-full flex-col items-start gap-1">
      <span id={`${id}-label`} className={fieldLabelClass}>
        {label}
        <Mark shown={marked} />
      </span>
      <button
        ref={button}
        id={`${id}-button`}
        type="button"
        aria-labelledby={`${id}-label ${id}-button`}
        aria-describedby={describedBy}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? `${id}-panel` : undefined}
        onPointerEnter={load}
        onFocus={load}
        onClick={() => {
          load();
          setState(open ? 'closed' : 'open');
        }}
        className={`${controlClass} inline-flex max-w-64 items-center gap-2`}
      >
        <span className="truncate">{value}</span>
        <svg aria-hidden="true" viewBox="0 0 12 12" className="size-3 shrink-0" fill="none">
          <path d="m2 4 4 4 4-4" stroke="currentColor" strokeWidth="1.5" />
        </svg>
      </button>
      {open && (
        <div
          ref={inline ? undefined : keepInside}
          id={`${id}-panel`}
          role="dialog"
          aria-labelledby={`${id}-label`}
          className={`w-88 rounded-lg border border-control bg-card p-3 ${
            inline ? 'max-w-full' : 'absolute top-full z-20 mt-1 max-w-[calc(100vw-2rem)] shadow-lg'
          }`}
        >
          {panels === null || panels === 'failed' ? (
            <PanelStatus failed={panels === 'failed'} />
          ) : (
            children(panels, close)
          )}
        </div>
      )}
    </div>
  );
}

/** What stands in for the panels, or the phone's sheet, until their file is here. */
export function PanelStatus({ failed }: { failed: boolean }) {
  const t = useTranslations('Explorer.filters');
  if (!failed) return <p>{t('loading')}</p>;
  return (
    <div role="alert">
      <p>{t('failed')}</p>
      <button
        type="button"
        onClick={() => {
          window.location.reload();
        }}
        className={`${buttonClass} mt-2`}
      >
        {t('reload')}
      </button>
    </div>
  );
}
