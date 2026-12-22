'use client';

import { createContext, useContext } from 'react';

import type { aiMarks as AiMarksOf, Markable } from '@/core/ai-marks';

import { AI_MARK_ID } from '../ask/ids';

const NONE: ReadonlySet<Markable> = new Set();

/** The controls that still hold what the AI's query gave them (plan 4.5, 7.11). */
export const AiMarks = createContext<ReadonlySet<Markable>>(NONE);

/**
 * Which controls are marked comes with asking, not with the page (plan 10.3): there is nothing to mark
 * before an answer, and answers come only once asking has loaded.
 */
let marksOf: typeof AiMarksOf | undefined;
export const loadMarks = () =>
  import('@/core/ai-marks').then(({ aiMarks }) => {
    marksOf = aiMarks;
  });

/** The marks for the view shown, given the query that came from a question. */
export const marksFor: typeof AiMarksOf = (fromAi, shown) =>
  fromAi && marksOf ? marksOf(fromAi, shown) : NONE;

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
