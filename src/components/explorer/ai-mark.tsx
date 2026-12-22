'use client';

import { createContext, useContext } from 'react';

import type { Markable } from '@/core/ai-marks';

/** The controls that still hold what the AI's query gave them (plan 4.5, 7.11). */
export const AiMarks = createContext<ReadonlySet<Markable>>(new Set());

/** The element that says "Set from your question". The explorer has one, for every control to point at. */
export const AI_MARK_ID = 'set-from-question';

/** For the control itself: its accessible description, if the AI set it. */
export const useMark = (part: Markable | undefined) => {
  const marks = useContext(AiMarks);
  const marked = part !== undefined && marks.has(part);
  return { marked, describedBy: marked ? AI_MARK_ID : undefined };
};

/** The small marker beside a control's name. A shape, so that it doesn't depend on its colour. */
export function Mark({ shown }: { shown: boolean }) {
  return shown ? (
    <svg aria-hidden="true" viewBox="0 0 12 12" className="ms-1 inline size-3 text-accent">
      <path d="M6 0 7.5 4.5 12 6 7.5 7.5 6 12 4.5 7.5 0 6 4.5 4.5Z" fill="currentColor" />
    </svg>
  ) : null;
}
