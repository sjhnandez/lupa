/** Sends one of the events, by name, with its data. Once the reader has left, it goes nowhere. */
export type Send<Events> = <Name extends keyof Events & string>(
  event: Name,
  data: Events[Name],
) => void;

const HEADERS = {
  'Content-Type': 'text/event-stream; charset=utf-8',
  // `no-transform` keeps `next start` and proxies from compressing it, which would hold events back.
  'Cache-Control': 'no-store, no-transform',
  'X-Accel-Buffering': 'no',
};

/**
 * Answers with server-sent events (plan 7.7), each with its data as JSON. `run` goes on to its end even if
 * the reader leaves, since there is a budget to settle; `onLeave` is how it hears about that. `finished`
 * is done when `run` is, and `run` must not throw.
 */
export function eventStream<Events>(
  run: (send: Send<Events>) => Promise<void>,
  onLeave: () => void = () => undefined,
): { response: Response; finished: Promise<void> } {
  const encoder = new TextEncoder();
  let open = true;
  let finished = Promise.resolve();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      const send: Send<Events> = (event, data) => {
        if (!open) return;
        // JSON has no raw line breaks, so the data is always one line.
        controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      };
      finished = run(send).finally(() => {
        if (open) controller.close();
        open = false;
      });
    },
    cancel() {
      open = false;
      onLeave();
    },
  });
  return { response: new Response(body, { headers: HEADERS }), finished };
}
