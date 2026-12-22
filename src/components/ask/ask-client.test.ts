import { afterEach, describe, expect, it, vi } from 'vitest';

import { encodeSpec } from '@/core/encode';
import type { QuerySpec } from '@/core/spec';

import { askQuestion, explainView, serverEvents } from './ask-client';

const spec: QuerySpec = {
  v: 1,
  filters: { direction: 'out' },
  view: { kind: 'total', metric: 'sum' },
};
const about = { datasetId: 'us', locale: 'en', token: 'a-token' } as const;
const signal = () => new AbortController().signal;

/** A stream of these bytes, cut where the test says. */
function streamOf(...chunks: (string | Uint8Array<ArrayBuffer>)[]) {
  const cancelled = vi.fn();
  const encoder = new TextEncoder();
  const left = chunks.map((chunk) => (typeof chunk === 'string' ? encoder.encode(chunk) : chunk));
  const body = new ReadableStream<Uint8Array<ArrayBuffer>>({
    pull(controller) {
      const next = left.shift();
      if (next) controller.enqueue(next);
      else controller.close();
    },
    cancel: cancelled,
  });
  return { body, cancelled };
}
const sse = (event: string, data: unknown) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;

const fetched = vi.fn<typeof fetch>();
const answering = (response: Response) => {
  fetched.mockReset().mockResolvedValue(response);
  vi.stubGlobal('fetch', fetched);
};
const sent = () => JSON.parse(fetched.mock.calls[0]?.[1]?.body as string) as unknown;

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('serverEvents', () => {
  it('reads events however the stream is cut, even inside a letter', async () => {
    const bytes = new TextEncoder().encode(sse('delta', { text: 'café ' }) + sse('done', {}));
    for (let cut = 1; cut < bytes.length; cut += 1) {
      const { body } = streamOf(bytes.slice(0, cut), bytes.slice(cut));
      const events = [];
      for await (const event of serverEvents(body)) events.push(event);
      expect(events, `cut at ${String(cut)}`).toEqual([
        { event: 'delta', data: '{"text":"café "}' },
        { event: 'done', data: '{}' },
      ]);
    }
  });

  it('lets go of the stream when the reader stops early', async () => {
    const { body, cancelled } = streamOf(sse('delta', { text: 'a' }), sse('delta', { text: 'b' }));
    for await (const { event } of serverEvents(body)) {
      expect(event).toBe('delta');
      break;
    }
    expect(cancelled).toHaveBeenCalledOnce();
  });
});

describe('askQuestion', () => {
  const ask = (at = signal()) => askQuestion({ ...about, question: 'Coffee this month' }, at);

  it('sends the question and returns the answer', async () => {
    const answer = { outcome: { kind: 'query', spec }, meta: { source: 'live' } };
    answering(Response.json(answer));
    expect(await ask()).toEqual(answer);
    expect(fetched.mock.calls[0]?.[0]).toBe('/api/ask');
    expect(sent()).toEqual({
      question: 'Coffee this month',
      ds: 'us',
      locale: 'en',
      token: 'a-token',
    });
  });

  it("returns the server's reason", async () => {
    const limited = { error: 'rate_limited', scope: 'visitor', resetsAt: '2026-11-18T15:00:00Z' };
    answering(Response.json(limited, { status: 429 }));
    expect(await ask()).toEqual({ failure: limited });
  });

  it.each([
    ['a page that is not ours', new Response('<h1>502</h1>', { status: 502 })],
    ['JSON without a reason', Response.json(null, { status: 500 })],
  ])('says that it failed for %s', async (_, response) => {
    answering(response);
    expect(await ask()).toEqual({ failure: { error: 'ai_failed' } });
  });

  it('tells no connection from a question taken back', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')));
    expect(await ask()).toEqual({ failure: { error: 'offline' } });
    await expect(ask(AbortSignal.abort())).rejects.toThrow('Failed to fetch');
  });
});

describe('explainView', () => {
  const explain = async (body: BodyInit | null, at = signal()) => {
    answering(new Response(body, { headers: { 'Content-Type': 'text/event-stream' } }));
    const texts: string[] = [];
    const last = await explainView({ ...about, spec }, (text) => texts.push(text), at);
    return { texts, last };
  };

  it('passes the words on, then the last event', async () => {
    const done = { text: 'You spent $5.', verified: true, meta: { source: 'live' } };
    const { body } = streamOf(
      sse('meta', { source: 'live' }) + sse('delta', { text: 'You ' }),
      sse('delta', { text: 'spent $5.' }),
      sse('done', done),
    );
    expect(await explain(body)).toEqual({ texts: ['You ', 'spent $5.'], last: done });
    expect(sent()).toEqual({ s: encodeSpec(spec), ds: 'us', locale: 'en', token: 'a-token' });
  });

  it('returns a failure that comes after some words', async () => {
    const { body } = streamOf(sse('delta', { text: 'You ' }), sse('error', { error: 'ai_busy' }));
    expect(await explain(body)).toEqual({
      texts: ['You '],
      last: { failure: { error: 'ai_busy' } },
    });
  });

  it('counts a stream that just ends as a failure', async () => {
    const { body } = streamOf(sse('delta', { text: 'You ' }));
    expect((await explain(body)).last).toEqual({ failure: { error: 'ai_failed' } });
  });
});
