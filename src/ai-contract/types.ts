/**
 * The AI contract (plan 7.9): the boundary between the app and the maintainer's module in src/ai/. The
 * app calls an AiModule through src/server/ai-registry.ts, and checks what comes back with schemas.ts.
 * checks.ts lists the limits it must keep (plan 8.2), and ADR 0002 has the reasons.
 */
import type { Facts } from '../core/facts.ts';
import type { MerchantMatch } from '../core/search-text.ts';
import type { Kind, QuerySpec } from '../core/spec.ts';

export type { Facts, MerchantMatch, QuerySpec };

export type ModelId = 'deepseek-flash' | 'deepseek-v4-pro';

export type Locale = 'en' | 'es';

/**
 * What a question is about: the dataset, its dates and its names. No transactions, and no merchants
 * either, since there are hundreds: `tools.findMerchants` looks them up.
 */
export type CatalogContext = {
  dataset: 'us' | 'co';
  /** Every amount is in it. */
  currency: 'USD' | 'COP';
  /** How amounts and dates are written for this reader and dataset: "en-US", "es-CO". */
  formattingLocale: string;
  timeZone: string;
  /** The dataset's local date, YYYY-MM-DD. */
  today: string;
  weekStart: 'sun' | 'mon';
  /** The days with data. The last one is yesterday. */
  window: { from: string; to: string };
  /** Each parent, with a null `parentId`, then its children. Names in both languages. */
  categories: { id: string; parentId: string | null; en: string; es: string }[];
  accounts: { id: string; kind: 'checking' | 'credit' | 'savings'; en: string; es: string }[];
  /** The kinds of transaction a spec can filter by. */
  kinds: readonly Kind[];
};

export interface AiModule {
  /** Bump on any prompt, tool or schema change; used in cache keys and eval reports. */
  readonly version: string;
  /** Rejects only with an AiError (errors.ts). */
  parse(input: ParseInput, opts: CallOptions): Promise<ParseOutcome>;
  /** One or more deltas, then exactly one `done`. Throws only an AiError. */
  explain(input: ExplainInput, opts: CallOptions): AsyncIterable<ExplainEvent>;
}

export type CreateAi = (deps: { apiKey: string }) => AiModule;

export type CallOptions = { model: ModelId; signal: AbortSignal; requestId: string };

export type ParseInput = {
  /** Already validated: trimmed, NFC-normalized, 1–300 characters. */
  question: string;
  /** The interface language. The question can be in either. */
  locale: Locale;
  context: CatalogContext;
  /** Read-only. The same function as /api/merchants (src/db/find-merchants.ts), best match first. */
  tools: { findMerchants(query: string, limit?: number): Promise<MerchantMatch[]> };
};

export type ClarifyDimension = 'merchant' | 'amount' | 'account' | 'period' | 'category';

export type UnsupportedReason =
  'off_topic' | 'action_request' | 'unavailable_data' | 'other_currency' | 'unsafe';

export type ParseResult =
  | { kind: 'query'; spec: QuerySpec }
  | { kind: 'clarify'; dimension: ClarifyDimension; options: QuerySpec[] } // 2–4 options
  | { kind: 'unsupported'; reason: UnsupportedReason };

export type ParseOutcome = { result: ParseResult; trace: Trace };

export type ExplainInput = { locale: Locale; spec: QuerySpec; facts: Facts };

/** The text of `done` is the one that stays: a second attempt can differ from what was streamed. */
export type ExplainEvent =
  { type: 'delta'; text: string } | { type: 'done'; text: string; verified: boolean; trace: Trace };

export type Trace = {
  /** Every API call, failed ones included. */
  calls: {
    model: string;
    /** Input that wasn't in the cache. DeepSeek's own count includes what was: take that off. */
    inputTokens: number;
    /** With the tokens spent on thinking, which are billed as output. */
    outputTokens: number;
    cacheReadTokens: number;
    /** 0 on DeepSeek, which has no price for writing to the cache. */
    cacheWriteTokens: number;
    latencyMs: number;
    stopReason: string;
  }[];
  toolCalls: { name: string; input: unknown; resultCount: number; latencyMs: number }[];
  /** How many times invalid output was sent back to be fixed. */
  repairs: number;
};
