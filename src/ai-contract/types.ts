/**
 * The AI contract (plan 7.9): the boundary between the app and Sebastian's module in src/ai/.
 *
 * M0 placeholder. In M1, QuerySpec, CatalogContext, MerchantMatch and Facts become the real types
 * from src/core; M3 adds the Zod schemas, the registry and the contract tests. The shapes below
 * already match the plan, so src/ai/ can be written against them from the `ai-handover` tag on.
 */

export type ModelId = 'claude-haiku-5-5' | 'claude-sonnet-5-5' | 'claude-opus-5-5';

// Placeholders until M1 (src/core/spec.ts, the catalog, merchant search and buildFacts).
export type QuerySpec = { v: 1; filters: Record<string, unknown>; view: Record<string, unknown> };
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
