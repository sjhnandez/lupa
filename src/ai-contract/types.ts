/**
 * The AI contract (plan 7.9): the boundary between the app and the maintainer's module in src/ai/.
 *
 * QuerySpec is the real type from src/core/spec.ts (M1.4). CatalogContext, MerchantMatch and
 * Facts are still placeholders until merchant search (M1.8) and buildFacts (M1.7); M3 adds the
 * Zod schemas, the registry and the contract tests. The shapes match the plan, so src/ai/ can be
 * written against them from the `ai-handover` tag on.
 */
import type { QuerySpec } from '@/core/spec';

export type { QuerySpec };

export type ModelId = 'claude-haiku-5-5' | 'claude-sonnet-5-5' | 'claude-opus-5-5';

// Placeholders until merchant search (M1.8) and buildFacts (M1.7).
export type CatalogContext = Record<string, unknown>;
export type MerchantMatch = { id: string; name: string; score: number };
export type Facts = Record<string, unknown>;

export type Locale = 'en' | 'es';

export interface AiModule {
  /** Bump on any prompt, tool or schema change; used in cache keys and eval reports. */
  readonly version: string;
  parse(input: ParseInput, opts: CallOptions): Promise<ParseOutcome>;
  explain(input: ExplainInput, opts: CallOptions): AsyncIterable<ExplainEvent>;
}

export type CreateAi = (deps: { apiKey: string }) => AiModule;

export type CallOptions = { model: ModelId; signal: AbortSignal; requestId: string };

export type ParseInput = {
  /** Already validated: trimmed, NFC-normalized, 1–300 characters. */
  question: string;
  /** The interface language. */
  locale: Locale;
  context: CatalogContext;
  /** Read-only. The same function as /api/merchants. */
  tools: { findMerchants(query: string, limit?: number): Promise<MerchantMatch[]> };
};

export type ClarifyDimension = 'merchant' | 'amount' | 'account' | 'period' | 'category';

export type UnsupportedReason =
  'off_topic' | 'action_request' | 'unavailable_data' | 'other_currency' | 'unsafe';

export type ParseOutcome = {
  result:
    | { kind: 'query'; spec: QuerySpec }
    | { kind: 'clarify'; dimension: ClarifyDimension; options: QuerySpec[] } // 2–4 options
    | { kind: 'unsupported'; reason: UnsupportedReason };
  trace: Trace;
};

export type ExplainInput = { locale: Locale; spec: QuerySpec; facts: Facts };

export type ExplainEvent =
  { type: 'delta'; text: string } | { type: 'done'; text: string; verified: boolean; trace: Trace };

export type Trace = {
  calls: {
    model: string;
    inputTokens: number;
    outputTokens: number;
    cacheReadTokens: number;
    cacheWriteTokens: number;
    latencyMs: number;
    stopReason: string;
  }[];
  toolCalls: { name: string; input: unknown; resultCount: number; latencyMs: number }[];
  repairs: number;
};
