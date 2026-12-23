'use client';

import type { QuerySpec } from '@/core/spec';
import type { Dataset } from '@/data/catalog/types';
import type { AnswerMeta } from '@/server/ai-meta';

import { BotCheckNote, Clarify, Failed, Unsupported } from './ask-notice';
import type { AskState } from './use-ask';

/** What came of a question, when it isn't simply a new view (plan 4.6), or what it waits for. */
export function AskOutcome({
  state,
  dataset,
  onRetry,
  onChoose,
}: {
  state: Exclude<AskState, { status: 'idle' }>;
  dataset: Dataset;
  onRetry: () => void;
  onChoose: (spec: QuerySpec, meta: AnswerMeta) => void;
}) {
  if (state.status === 'asking') return state.needsVisitor ? <BotCheckNote /> : null;
  if (state.status === 'failed') return <Failed failure={state.failure} onRetry={onRetry} />;
  const { outcome, labels, meta } = state.answer;
  switch (outcome.kind) {
    case 'query':
      return null;
    case 'unsupported':
      return <Unsupported reason={outcome.reason} dataset={dataset} />;
    case 'clarify':
      return (
        <Clarify
          dimension={outcome.dimension}
          options={outcome.options.map((spec, index) => ({ spec, label: labels[index] ?? '' }))}
          onChoose={(spec) => {
            onChoose(spec, meta);
          }}
        />
      );
  }
}
