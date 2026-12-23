import { describe, expect, it, vi } from 'vitest';

import { eventStream, type Send } from './event-stream';

type Events = { word: { text: string }; end: { n: number } };

describe('eventStream', () => {
  it('sends each event with its data on one line, and closes at the end', async () => {
    let sendLater: Send<Events> | undefined;
    const { response, finished } = eventStream<Events>(async (send) => {
      sendLater = send;
      send('word', { text: 'two\nlines' });
      await Promise.resolve();
      send('end', { n: 1 });
    });
    expect(await response.text()).toBe(
      'event: word\ndata: {"text":"two\\nlines"}\n\nevent: end\ndata: {"n":1}\n\n',
    );
    await finished;
    // It is closed now, so a late event goes nowhere.
    expect(() => sendLater?.('word', { text: 'too late' })).not.toThrow();
  });

  it('is not compressed or stored on the way, which would hold the events back', () => {
    const { response } = eventStream<Events>(() => Promise.resolve());
    expect(Object.fromEntries(response.headers)).toEqual({
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-store, no-transform',
      'x-accel-buffering': 'no',
    });
  });

  it('sends each event when it happens', async () => {
    const gate = Promise.withResolvers<undefined>();
    const { response, finished } = eventStream<Events>(async (send) => {
      send('word', { text: 'first' });
      await gate.promise;
      send('end', { n: 2 });
    });
    const reader = response.body?.getReader();
    const first = await reader?.read();
    expect(new TextDecoder().decode(first?.value)).toContain('first');
    gate.resolve(undefined);
    await finished;
    expect(new TextDecoder().decode((await reader?.read())?.value)).toContain('"n":2');
    expect(await reader?.read()).toMatchObject({ done: true });
  });

  it('tells the work that the reader left, and lets it finish', async () => {
    const gate = Promise.withResolvers<undefined>();
    const onLeave = vi.fn();
    let sendLater: Send<Events> | undefined;
    const atTheEnd = vi.fn();
    const { response, finished } = eventStream<Events>(async (send) => {
      sendLater = send;
      await gate.promise;
      send('end', { n: 3 });
      atTheEnd();
    }, onLeave);
    expect(onLeave).not.toHaveBeenCalled();
    await response.body?.cancel();
    expect(onLeave).toHaveBeenCalledOnce();
    expect(() => sendLater?.('word', { text: 'to nobody' })).not.toThrow();
    gate.resolve(undefined);
    await expect(finished).resolves.toBeUndefined();
    expect(atTheEnd).toHaveBeenCalledOnce();
  });
});
