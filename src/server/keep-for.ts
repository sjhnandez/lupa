import { within } from './within';

/**
 * Loads a value at most once every `ms`, however many ask for it, and says how long the kept one still
 * counts as new. Whoever asks while it loads waits for the same load. A failure isn't kept, and neither is a
 * load that takes longer than `patienceMs`: a lost connection may never answer.
 */
export function keepFor<T>(ms: number, load: () => Promise<T>, patienceMs: number) {
  let kept: { until: number; value: Promise<T> } | undefined;
  return async (): Promise<{ value: T; leftMs: number }> => {
    if (!kept || Date.now() >= kept.until) {
      const fresh = { until: Date.now() + ms, value: within(load(), patienceMs) };
      kept = fresh;
      fresh.value.catch(() => {
        if (kept === fresh) kept = undefined;
      });
    }
    const { until, value } = kept;
    return { value: await value, leftMs: Math.max(0, until - Date.now()) };
  };
}
