import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Db } from '@/db/client';

import { logAiRequest, logTurnedAway, type AiRequest } from './ai-log';

// What Postgres keeps of it is in guards.int.test.ts.
const values = vi.fn<(row: Record<string, unknown>) => Promise<void>>();
const db = { insert: () => ({ values }) } as unknown as Db;

const call = {
  model: 'deepseek-v4-pro',
  inputTokens: 1000,
  outputTokens: 100,
  cacheReadTokens: 10_000,
  cacheWriteTokens: 2000,
  latencyMs: 900,
  stopReason: 'tool_use',
};
const request: AiRequest = {
  requestId: 'req-1',
  route: 'ask',
  source: 'live',
  datasetId: 'us',
  locale: 'en',
  question: 'How much did I spend at my doctor?',
  result: { kind: 'query' },
  model: 'deepseek-v4-pro',
  aiVersion: '2026-12-20.1',
  trace: {
    calls: [call, { ...call, cacheWriteTokens: 0 }],
    toolCalls: [{ name: 'findMerchants', input: {}, resultCount: 1, latencyMs: 5 }],
    repairs: 0,
  },
  latencyMs: 1834.6,
  ipHash: 'abc123',
};

describe('logAiRequest', () => {
  beforeEach(() => {
    values.mockReset().mockResolvedValue();
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });
  const stored = () => values.mock.lastCall?.[0];
  const line = () => String(vi.mocked(console.info).mock.calls[0]?.[0]);

  it('keeps no row when there is no room for it, but still writes the line', async () => {
    await logAiRequest(db, request, () => Promise.resolve(false));
    expect(values).not.toHaveBeenCalled();
    expect(line()).toContain('"requestId":"req-1"');
  });

  it('adds up the calls and what they cost', async () => {
    await logAiRequest(db, request);
    expect(values).toHaveBeenCalledOnce();
    expect(stored()).toMatchObject({
      question: request.question,
      ipHash: 'abc123',
      resultKind: 'query',
      errorCode: null,
      inputTokens: 2000,
      outputTokens: 200,
      cacheReadTokens: 20_000,
      cacheWriteTokens: 2000,
      costUsd: '0.006952',
      latencyMs: 1835,
      toolCalls: 1,
    });
  });

  it('keeps the question and the address out of the log line', async () => {
    await logAiRequest(db, request);
    expect(JSON.parse(line())).toMatchObject({
      event: 'ai_request',
      requestId: 'req-1',
      route: 'ask',
      source: 'live',
      costUsd: '0.006952',
    });
    expect(line()).not.toMatch(/doctor|abc123|question|ipHash/);
  });

  it('counts no tokens for an answer that was recorded', async () => {
    await logAiRequest(db, { ...request, source: 'recorded', trace: undefined });
    expect(stored()).toMatchObject({ inputTokens: 0, costUsd: '0.000000', toolCalls: 0 });
  });

  it('keeps what the budget counted when there is no trace to add up', async () => {
    await logAiRequest(db, { ...request, trace: undefined, costUsd: 0.03 });
    expect(stored()).toMatchObject({ inputTokens: 0, costUsd: '0.030000' });
  });

  it('tells an error from a visitor who left', async () => {
    await logAiRequest(db, { ...request, result: { error: 'timeout' } });
    expect(stored()).toMatchObject({ resultKind: null, errorCode: 'timeout' });
    await logAiRequest(db, { ...request, result: { error: 'aborted' } });
    expect(stored()).toMatchObject({ resultKind: 'aborted', errorCode: null });
  });

  it('never throws, and says what it could not store', async () => {
    values.mockRejectedValueOnce(new Error('disk full'));
    await expect(logAiRequest(db, request)).resolves.toBeUndefined();
    expect(console.error).toHaveBeenCalledExactlyOnceWith(
      "ai_requests: req-1 wasn't stored: disk full",
    );
    expect(console.info).toHaveBeenCalledOnce();
  });

  it('only writes a line for a request that was turned away', () => {
    logTurnedAway('req-2', 'explain', 'bot_check_failed');
    expect(JSON.parse(line())).toEqual({
      event: 'ai_turned_away',
      requestId: 'req-2',
      route: 'explain',
      reason: 'bot_check_failed',
    });
    expect(values).not.toHaveBeenCalled();
  });
});
