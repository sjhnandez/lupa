'use client';

import type { ComponentProps } from 'react';

import { canonicalJson } from '@/core/encode';
import type { QuerySpec } from '@/core/spec';

import { ExplainPanel } from './explain-panel';
import { HowAnswered } from './how-answered';

type How = ComponentProps<typeof HowAnswered>;

/** What comes below an answer (plan 4.5): its explanation, and how it was answered. */
export function AnswerDetails({
  spec,
  sql,
  asked,
  canExplain,
  dataset,
}: Pick<How, 'spec' | 'sql' | 'dataset'> & {
  /** The last query that came from a question. */
  asked: (NonNullable<How['asked']> & { spec: QuerySpec }) | null;
  canExplain: boolean;
}) {
  return (
    <>
      {canExplain && <ExplainPanel spec={spec} dataset={dataset} />}
      <HowAnswered
        spec={spec}
        sql={sql}
        asked={asked}
        isEdited={asked !== null && canonicalJson(asked.spec) !== canonicalJson(spec)}
        dataset={dataset}
      />
    </>
  );
}
