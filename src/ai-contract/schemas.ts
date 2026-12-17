import { z } from 'zod';

import { QuerySpecSchema } from '../core/spec.ts';

import type { ExplainEvent, ParseOutcome, Trace } from './types.ts';

/**
 * The shapes an AiModule returns (plan 7.9), checked at run time: a module is trusted no more than a
 * request. Strict, like the spec's schema. `satisfies` keeps them in step with types.ts. Whether a spec's
 * ids exist is validateSpec's job (checks.ts does both).
 */

const Count = z.int().nonnegative();
const Milliseconds = z.number().nonnegative();

export const TraceSchema = z.strictObject({
  calls: z.array(
    z.strictObject({
      model: z.string().min(1),
      inputTokens: Count,
      outputTokens: Count,
      cacheReadTokens: Count,
      cacheWriteTokens: Count,
      latencyMs: Milliseconds,
      stopReason: z.string(),
    }),
  ),
  toolCalls: z.array(
    z.strictObject({
      name: z.string().min(1),
      input: z.unknown(),
      resultCount: Count,
      latencyMs: Milliseconds,
    }),
  ),
  repairs: Count,
}) satisfies z.ZodType<Trace>;

export const CLARIFY_OPTIONS = { min: 2, max: 4 } as const;

export const ParseOutcomeSchema = z.strictObject({
  result: z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('query'), spec: QuerySpecSchema }),
    z.strictObject({
      kind: z.literal('clarify'),
      dimension: z.enum(['merchant', 'amount', 'account', 'period', 'category']),
      options: z.array(QuerySpecSchema).min(CLARIFY_OPTIONS.min).max(CLARIFY_OPTIONS.max),
    }),
    z.strictObject({
      kind: z.literal('unsupported'),
      reason: z.enum([
        'off_topic',
        'action_request',
        'unavailable_data',
        'other_currency',
        'unsafe',
      ]),
    }),
  ]),
  trace: TraceSchema,
}) satisfies z.ZodType<ParseOutcome>;

export const ExplainEventSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('delta'), text: z.string() }),
  z.strictObject({
    type: z.literal('done'),
    text: z.string(),
    verified: z.boolean(),
    trace: TraceSchema,
  }),
]) satisfies z.ZodType<ExplainEvent>;
