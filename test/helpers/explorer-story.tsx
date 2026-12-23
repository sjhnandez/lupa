import { useSearchParams } from '@storybook/nextjs-vite/navigation.mock';
import { ReadonlyURLSearchParams } from 'next/navigation';
import { useMemo, type ComponentProps } from 'react';

import { AskExamples } from '@/components/ask/ask-examples';
import type { Turnstile } from '@/components/ask/turnstile';
import type { Explorer } from '@/components/explorer/explorer';
import { defaultSpec } from '@/core/default-spec';
import { decodeSpecText } from '@/core/encode';
import type { Locale } from '@/core/format';
import { QuerySpecSchema } from '@/core/spec';
import type { DatasetId } from '@/data/catalog';
import { examples } from '@/data/examples';
import { explorerCatalog } from '@/server/explorer-catalog';

import { queryAnswer } from './answers';
import { openUrl, useSearchParams as searchParamsOfTheUrl } from './navigation';

/**
 * The explorer as the server first draws it, and the routes it calls, for stories: Storybook has no server.
 * Today is 2026-11-18.
 */

export const STORY_TODAY = '2026-11-18';

const questions = (datasetId: DatasetId, locale: Locale) =>
  examples(datasetId, locale, STORY_TODAY).map(({ question }) => question);

export function openedExplorer(
  datasetId: DatasetId,
  locale: Locale,
  { enabled = true }: { enabled?: boolean } = {},
): ComponentProps<typeof Explorer> {
  const opening = defaultSpec(STORY_TODAY);
  return {
    defaultSpec: opening,
    today: STORY_TODAY,
    catalog: explorerCatalog(datasetId, locale),
    ask: { enabled, examples: questions(datasetId, locale) },
    askBelow: <AskExamples examples={questions(datasetId, locale)} enabled={enabled} demo />,
    initial: {
      request: { datasetId, spec: opening, locale, page: 0 },
      answer: queryAnswer(datasetId, STORY_TODAY, locale, opening),
      answeredAt: Date.now(),
    },
  };
}

type Reply = () => Response | Promise<Response>;

/** What /api/ask and /api/explain answer in a story. Without one, a request waits for ever. */
export type StoryRoutes = { ask?: Reply; explain?: Reply };

const waiting = () => new Promise<Response>(() => undefined);

/** The URL's query, as Next.js gives it: it follows `history.pushState`, and Back. */
function useQueryOfTheUrl(): ReadonlyURLSearchParams {
  const params = searchParamsOfTheUrl();
  return useMemo(() => new ReadonlyURLSearchParams(params), [params]);
}

/** Cloudflare's script never loads in a story. This one passes everyone at once. */
const passing: Turnstile = {
  render: (_, { callback }) => {
    queueMicrotask(() => {
      callback('a-token');
    });
    return 'widget';
  },
  remove: () => undefined,
};

/**
 * A story's `beforeEach`: answers the explorer's requests, /api/query with real answers from the data and
 * the AI routes as told, and lets the explorer keep its state in the URL as it does in Next.js, where
 * Storybook's `useSearchParams` stays put. Undoes it all afterwards.
 */
export const withRoutes =
  ({ ask = waiting, explain = waiting }: StoryRoutes = {}) =>
  () => {
    const { fetch } = globalThis;
    const { turnstile } = window;
    const { href } = window.location;
    openUrl(window.location.pathname);
    useSearchParams.mockImplementation(useQueryOfTheUrl);
    window.turnstile = passing;
    globalThis.fetch = async (input) => {
      const url = new URL(input instanceof Request ? input.url : input, window.location.href);
      switch (url.pathname) {
        case '/api/ask':
          return ask();
        case '/api/explain':
          return explain();
        case '/api/query': {
          const text = decodeSpecText(url.searchParams.get('s') ?? '');
          const spec = text.ok ? QuerySpecSchema.safeParse(text.value) : null;
          if (!spec?.success) return new Response(null, { status: 400 });
          const datasetId = url.searchParams.get('ds') === 'co' ? 'co' : 'us';
          const locale = url.searchParams.get('locale') === 'es' ? 'es' : 'en';
          return Response.json(queryAnswer(datasetId, STORY_TODAY, locale, spec.data));
        }
        default:
          return Response.json({ merchants: [] });
      }
    };
    return () => {
      globalThis.fetch = fetch;
      window.turnstile = turnstile;
      useSearchParams.mockRestore();
      // openUrl put its own on the instance, over the prototype's.
      Reflect.deleteProperty(window.history, 'pushState');
      Reflect.deleteProperty(window.history, 'replaceState');
      window.history.replaceState(null, '', href);
    };
  };
