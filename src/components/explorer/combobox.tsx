'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';

import { keyAction } from '../keys';

export type Option = {
  id: string;
  label: string;
  /** `some`: a group of which only a part is chosen. */
  state: 'on' | 'some' | 'off';
  /** Set in from the one above it. */
  nested?: boolean;
};
export type OptionGroup = { id: string; label: string; showLabel?: boolean; options: Option[] };

/**
 * Arrow keys, Home and End over a list that keeps the focus elsewhere (aria-activedescendant). It follows
 * an option by its id: when new results push it away, nothing is active until the next arrow key.
 */
export function useActiveOption(ids: readonly string[], start: string | null) {
  const [active, setActive] = useState(start);
  const at = active === null ? -1 : ids.indexOf(active);
  const index = at === -1 ? null : at;
  const onKeyDown = (event: KeyboardEvent, choose: (id: string) => void, withEnds: boolean) => {
    const to = keyAction(event, {
      ArrowDown: index === null ? 0 : (index + 1) % ids.length,
      ArrowUp: index === null ? ids.length - 1 : (index - 1 + ids.length) % ids.length,
      ...(withEnds ? { Home: 0, End: ids.length - 1 } : {}),
    });
    if (to !== undefined && ids.length > 0) {
      event.preventDefault();
      setActive(ids[to] ?? null);
    } else if (event.key === 'Enter' && index !== null && active !== null) {
      event.preventDefault();
      choose(active);
    }
  };
  return { active: index === null ? null : active, setActive, onKeyDown };
}

/** Keeps the active option in sight. */
export const scrollToActive = (element: HTMLElement | null) => {
  element?.scrollIntoView({ block: 'nearest' });
};

export function CheckMark({ state }: { state: Option['state'] }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" className="size-4 shrink-0" fill="none">
      {state !== 'off' && (
        <path
          d={state === 'on' ? 'm3 8.5 3.5 3.5L13 4.5' : 'M4 8h8'}
          stroke="currentColor"
          strokeWidth="2"
        />
      )}
    </svg>
  );
}

/**
 * A combobox that chooses several options (APG: editable combobox with list autocomplete). The focus
 * stays in the text field. The arrow keys move through the options and Enter turns one on or off.
 */
export function MultiCombobox({
  label,
  placeholder,
  text,
  onText,
  groups,
  onToggle,
  message,
}: {
  label: string;
  placeholder: string;
  text: string;
  onText: (text: string) => void;
  groups: OptionGroup[];
  onToggle: (id: string) => void;
  /** Read out and shown when there are no options, or beside them. */
  message: string | null;
}) {
  const t = useTranslations('Explorer.filters');
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const options = groups.flatMap((group) => group.options);
  const { active, setActive, onKeyDown } = useActiveOption(
    options.map((option) => option.id),
    null,
  );
  const optionId = (option: string) => `${id}-${option}`;

  useEffect(() => {
    input.current?.focus();
  }, []);

  return (
    <div>
      <input
        ref={input}
        type="text"
        role="combobox"
        // What can be read in it, so that saying it finds it (WCAG 2.5.3).
        aria-label={placeholder}
        aria-expanded={options.length > 0}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        aria-activedescendant={active === null ? undefined : optionId(active)}
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        maxLength={40}
        placeholder={placeholder}
        value={text}
        onChange={(event) => {
          onText(event.target.value);
          setActive(null);
        }}
        onKeyDown={(event) => {
          onKeyDown(event, onToggle, false);
        }}
        className="min-h-10 w-full rounded-md border border-control bg-page px-3 text-ink"
      />
      {options.length > 0 && (
        <div
          id={`${id}-list`}
          role="listbox"
          aria-label={label}
          aria-multiselectable="true"
          className="mt-2 max-h-72 overflow-y-auto"
        >
          {groups
            .filter((group) => group.options.length > 0)
            .map((group) => (
              <div key={group.id} role="group" aria-label={group.label}>
                {group.showLabel && (
                  <div aria-hidden="true" className="px-2 pt-2 pb-1 text-sm text-ink-secondary">
                    {group.label}
                  </div>
                )}
                {group.options.map((option) => (
                  // The text field handles the keys; aria-activedescendant points here.
                  // eslint-disable-next-line jsx-a11y/click-events-have-key-events
                  <div
                    key={option.id}
                    ref={option.id === active ? scrollToActive : undefined}
                    id={optionId(option.id)}
                    role="option"
                    aria-selected={option.state === 'on'}
                    tabIndex={-1}
                    // Keeps the focus in the text field.
                    onMouseDown={(event) => {
                      event.preventDefault();
                    }}
                    onClick={() => {
                      onToggle(option.id);
                    }}
                    className={`flex min-h-9 cursor-pointer items-center gap-2 rounded-md px-2 hover:bg-page ${
                      option.nested ? 'ps-6' : ''
                    } ${option.id === active ? 'bg-page outline-2 -outline-offset-2 outline-focus' : ''}`}
                  >
                    <CheckMark state={option.state} />
                    <span>
                      {option.label}
                      {option.state === 'some' && (
                        <>
                          {' '}
                          <span className="sr-only">{t('partly')}</span>
                        </>
                      )}
                    </span>
                  </div>
                ))}
              </div>
            ))}
        </div>
      )}
      <p role="status" className={message ? 'mt-2 text-sm text-ink-secondary' : 'sr-only'}>
        {message ?? t('options', { count: options.length })}
      </p>
    </div>
  );
}
