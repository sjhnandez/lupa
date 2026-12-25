import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { renderToString } from 'react-dom/server';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { defaultSpec } from '@/core/default-spec';
import { decodeSpecText, encodeSpec } from '@/core/encode';
import type { QuerySpec } from '@/core/spec';
import { examples } from '@/data/examples';
import type { AiFailure } from '@/server/ai-failure';
import type { AnswerMeta } from '@/server/ai-meta';
import type { AskAnswer } from '@/server/ask';
import { explorerCatalog } from '@/server/explorer-catalog';

import { queryAnswer } from '../../../test/helpers/answers';
import { answerMeta, explanation } from '../../../test/helpers/ask';
import en from '../../../messages/en.json';
import { openUrl } from '../../../test/helpers/navigation';
import { renderWithIntl } from '../../../test/render';
import { ExplorerView } from '../explorer/explorer-view';

import { AskBar, type AskSetup } from './ask-bar';
import { AskExamples } from './ask-examples';

vi.mock('next/navigation', () => import('../../../test/helpers/navigation'));

/** The ask interface (plan 4.2, 4.5, 4.6, 7.11), driven through the explorer as a visitor would. */

const TODAY = '2026-11-18';
const opening = defaultSpec(TODAY);
const EXAMPLES = examples('us', 'en', TODAY);
const QUESTIONS = EXAMPLES.map(({ question }) => question);

const restaurants: QuerySpec = {
  v: 1,
  filters: {
    period: { type: 'relative', unit: 'month', offset: -1 },
    categories: { include: ['restaurants'] },
    direction: 'out',
  },
  view: { kind: 'total', metric: 'sum' },
};

const answer = (outcome: AskAnswer['outcome'], about?: Partial<AnswerMeta>): AskAnswer => ({
  outcome,
  labels:
    outcome.kind === 'clarify' ? outcome.options.map((_, index) => `Option ${index + 1}`) : [],
  meta: answerMeta(about),
});

type Posted = { path: string; body: Record<string, unknown> };
let posted: Posted[] = [];
/** What /api/ask and /api/explain answer next. */
let replies: (Response | TypeError)[] = [];

const json = (body: unknown, status = 200) => Response.json(body, { status });
const failure = (body: AiFailure, status: number) => json(body, status);

beforeAll(() =>
  Promise.all([
    import('./ask-client'),
    import('./ask-outcome'),
    import('./answer-details'),
    import('../explorer/filter-panels'),
  ]),
);

beforeEach(() => {
  posted = [];
  replies = [];
  vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
    if (init.method === 'POST') {
      posted.push({
        path: url,
        body: JSON.parse(typeof init.body === 'string' ? init.body : '') as Record<string, unknown>,
      });
      const reply = replies.shift();
      if (!reply) throw new Error(`nothing to answer ${url} with`);
      // A TypeError is how fetch says the server couldn't be reached.
      return reply instanceof TypeError ? Promise.reject(reply) : Promise.resolve(reply);
    }
    const params = new URL(url, 'https://lupa.example').searchParams;
    const decoded = decodeSpecText(params.get('s') ?? '');
    if (!decoded.ok) throw new Error('no spec');
    return Promise.resolve(json(queryAnswer('us', TODAY, 'en', decoded.value as QuerySpec)));
  });
  // Cloudflare's script never loads here (plan 10.1). This one passes everyone at once.
  window.turnstile = {
    render: (_, { callback }) => {
      queueMicrotask(() => {
        callback('a-token');
      });
      return 'widget';
    },
    remove: () => undefined,
  };
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete window.turnstile;
});

/** A bot check that passes only when it is told to. */
function holdBotCheck() {
  let seen: Parameters<NonNullable<typeof window.turnstile>['render']> | undefined;
  let show = (): void => undefined;
  const shown = new Promise<void>((resolve) => {
    show = resolve;
  });
  window.turnstile = {
    render: (...args) => {
      seen = args;
      show();
      return 'widget';
    },
    remove: () => undefined,
  };
  const widget = () => {
    if (!seen) throw new Error('no bot check');
    return { container: seen[0], options: seen[1] };
  };
  return {
    shown,
    container: () => widget().container,
    pass: () => {
      widget().options.callback('a-token');
    },
    wait: (isWaiting: boolean) => {
      widget().options[`${isWaiting ? 'before' : 'after'}-interactive-callback`]();
    },
  };
}

function open({ enabled = true, demo = false }: Partial<AskSetup> & { demo?: boolean } = {}) {
  const steps = openUrl('/en');
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  renderWithIntl(
    <QueryClientProvider client={client}>
      <ExplorerView
        defaultSpec={opening}
        today={TODAY}
        catalog={explorerCatalog('us', 'en')}
        ask={{ enabled, examples: QUESTIONS }}
        askBelow={<AskExamples examples={QUESTIONS} enabled={enabled} demo={demo} />}
        initial={{
          request: { datasetId: 'us', spec: opening, locale: 'en', page: 0 },
          answer: queryAnswer('us', TODAY, 'en', opening),
          answeredAt: Date.now(),
        }}
      />
    </QueryClientProvider>,
  );
  return { steps };
}

const box = () => screen.getByRole('textbox', { name: 'Ask about your spending' });
/** Enter, as most do: the focus is in the box, and stays there. */
const askTyped = async (question: string) => {
  await userEvent.type(box(), `${question}{Enter}`);
};
const results = () => screen.getByRole('region', { name: 'Results' });
const described = (element: HTMLElement) =>
  (element.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .map((id) => document.getElementById(id)?.textContent)
    .join(' ');

describe('the ask bar', () => {
  it('has a visible label, six examples and twelve more behind a disclosure', async () => {
    open();
    expect(box()).toBeVisible();
    expect(screen.getByText('Ctrl K to focus')).toBeInTheDocument();
    const chips = screen.getByRole('list', { name: 'Examples' });
    expect(
      within(chips)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(QUESTIONS.slice(0, 6));
    await userEvent.click(screen.getByText('More examples'));
    const more = screen.getByRole('list', { name: 'More examples' });
    expect(within(more).getAllByRole('button')).toHaveLength(12);
    // Nothing takes the focus when the page opens (plan 4.2).
    expect(box()).not.toHaveFocus();
  });

  it('takes the focus with Ctrl K, and with ⌘K on a Mac', async () => {
    open();
    await userEvent.keyboard('{Control>}k{/Control}');
    expect(box()).toHaveFocus();
    box().blur();
    // Not with other keys held as well: those belong to the browser.
    await userEvent.keyboard('{Control>}{Shift>}k{/Shift}{/Control}');
    expect(box()).not.toHaveFocus();

    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (Macintosh)');
    await userEvent.keyboard('{Control>}k{/Control}');
    expect(box()).not.toHaveFocus();
    await userEvent.keyboard('{Meta>}k{/Meta}');
    expect(box()).toHaveFocus();
    vi.restoreAllMocks();
  });

  it('has no hint on keys where there is no room for it, so none is read out either', () => {
    vi.spyOn(window, 'matchMedia').mockImplementation(
      (query) =>
        Object.assign(new EventTarget(), {
          matches: query === '(width < 40rem)',
          media: query,
        }) as MediaQueryList,
    );
    open();
    expect(screen.queryByText('Ctrl K to focus')).toBeNull();
    expect(box()).toHaveAccessibleDescription('');
    vi.restoreAllMocks();
  });

  it('is switched off, and says so, when the AI is', () => {
    open({ enabled: false });
    expect(box()).toBeDisabled();
    expect(described(box())).toBe('The AI is switched off right now.');
    expect(screen.getByRole('button', { name: 'Ask' })).toBeDisabled();
    // Nor does Ctrl K take the browser's own shortcut for a box that can't take the focus.
    expect(screen.queryByText('Ctrl K to focus')).toBeNull();
    expect(fireEvent.keyDown(document, { key: 'k', ctrlKey: true })).toBe(true);
    // The filters still work.
    expect(screen.getByRole('button', { name: /^Period / })).toBeEnabled();
  });

  it("can't be sent before the page is hydrated, which would reload it without the view", () => {
    const html = renderToString(
      <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
        <AskBar
          setup={{ enabled: true, examples: QUESTIONS }}
          question={null}
          isAsking={false}
          onAsk={() => undefined}
          submit={{ current: null }}
          botCheck={{ current: null }}
          below={<AskExamples examples={QUESTIONS} enabled demo={false} />}
        />
      </NextIntlClientProvider>,
    );
    const form = new DOMParser().parseFromString(html, 'text/html').querySelector('form');
    // React's own placeholder, until it takes over: a plain form would go to `?q=…` and lose `ds` and `s`.
    expect(form?.getAttribute('action')).toMatch(/^javascript:throw /);
    expect(form?.getAttribute('method')).toBeNull();
  });

  it('wears the demo badge under the fake', () => {
    open({ demo: true });
    expect(
      screen.getByText('Demo mode: answers come from a scripted stand-in, not the AI'),
    ).toBeVisible();
  });
});

describe('an answer', () => {
  it('sets the view, marks what it set, and leaves the focus in the box', async () => {
    const { steps } = open();
    replies.push(json(answer({ kind: 'query', spec: restaurants })));
    await askTyped('restaurants last month');

    expect(posted).toEqual([
      {
        path: '/api/ask',
        body: { question: 'restaurants last month', ds: 'us', locale: 'en', token: 'a-token' },
      },
    ]);
    await waitFor(() => {
      expect(steps.at(-1)?.query.get('s')).toBe(encodeSpec(restaurants));
    });
    expect(steps.at(-1)?.query.get('q')).toBe('restaurants last month');
    expect(steps.at(-1)?.history).toBe('push');
    expect(box()).toHaveFocus();

    const period = screen.getByRole('button', { name: /^Period / });
    const direction = screen.getByRole('combobox', { name: 'Direction' });
    const account = screen.getByRole('combobox', { name: 'Account' });
    const tab = screen.getByRole('tab', { name: 'Total' });
    for (const control of [period, direction, tab]) {
      expect(described(control)).toBe('Set from your question');
    }
    // The AI didn't set the account.
    expect(account).not.toHaveAttribute('aria-describedby');

    // Editing a control takes its mark away, and only its own.
    await userEvent.selectOptions(direction, 'Money in and out');
    expect(direction).not.toHaveAttribute('aria-describedby');
    expect(described(period)).toBe('Set from your question');
  });

  it.each([
    ['the same question', 'restaurants last month'],
    ['another question with the same answer', 'how much for restaurants last month'],
  ])('is announced, and so is that it is on its way, also after %s', async (_, second) => {
    open();
    const said = () =>
      screen
        .getAllByRole('status')
        .map((region) => region.textContent)
        .filter(Boolean);
    const update = () => screen.getByText(/^Updated\. /);
    let release = (): void => undefined;
    const ask = async (question: string) => {
      const token = holdBotCheck();
      replies.push(json(answer({ kind: 'query', spec: restaurants })));
      await userEvent.clear(box());
      await askTyped(question);
      await token.shown;
      expect(said()).toContain('Asking…');
      release = token.pass;
      release();
      await waitFor(() => {
        expect(said()).toEqual([expect.stringMatching(/^Updated\. Total spending on Restaurants/)]);
      });
    };
    await ask('restaurants last month');
    const first = update();
    await ask(second);
    expect(update().textContent).toBe(first.textContent);
    expect(update()).not.toBe(first);
  });

  it.each([
    ['a question', 'How much did I spend?'],
    ['an explanation', null],
  ])('says so when the bot check waits for a click, for %s', async (_, question) => {
    open();
    const token = holdBotCheck();
    if (question === null) {
      replies.push(explanation().response);
      await userEvent.click(await screen.findByRole('button', { name: 'Explain' }));
    } else {
      replies.push(json(answer({ kind: 'query', spec: restaurants })));
      await askTyped(question);
    }
    await token.shown;
    act(() => {
      token.wait(true);
    });
    const note = await screen.findByRole('alert');
    expect(note.textContent).toMatch(/^Cloudflare needs you to confirm that you're not a bot\./);
    // It is above the box it is about.
    expect(note.compareDocumentPosition(token.container())).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    act(() => {
      token.wait(false);
    });
    expect(screen.queryByRole('alert')).toBeNull();
    token.pass();
    await waitFor(() => {
      expect(posted).toHaveLength(1);
    });
  });

  it('is asked with the Ask button too', async () => {
    open();
    replies.push(json(answer({ kind: 'query', spec: restaurants })));
    await userEvent.type(box(), 'restaurants last month');
    await userEvent.click(screen.getByRole('button', { name: 'Ask' }));
    expect(posted[0]?.body).toMatchObject({ question: 'restaurants last month' });
  });

  it('answers an example without a bot check', async () => {
    open();
    const [first] = EXAMPLES;
    if (!first) throw new Error('no examples');
    replies.push(
      json(
        answer(
          { kind: 'query', spec: first.spec },
          { source: 'recorded', recordedOn: '2026-11-02' },
        ),
      ),
    );
    const chips = screen.getByRole('list', { name: 'Examples' });
    await userEvent.click(within(chips).getByRole('button', { name: first.question }));
    expect(posted[0]?.body).toEqual({ question: first.question, ds: 'us', locale: 'en' });
    expect(box()).toHaveValue(first.question);

    await userEvent.click(await screen.findByText('How this was answered'));
    expect(
      screen.getByText('Recorded answer · deepseek-flash · November 2, 2026'),
    ).toBeInTheDocument();
  });

  it('shows how it was answered, and says when the view was changed since', async () => {
    open();
    replies.push(
      json(
        answer(
          { kind: 'query', spec: restaurants },
          {
            toolCalls: [
              { name: 'findMerchants', input: { query: 'sushi' }, resultCount: 2, latencyMs: 40 },
            ],
          },
        ),
      ),
    );
    await askTyped('restaurants last month');
    await userEvent.click(await screen.findByText('How this was answered'));
    const how = () => screen.getByText('How this was answered').closest('details');
    const row = (name: string) =>
      within(how() ?? document.body).getByText(name).nextElementSibling?.textContent;
    expect(row('Question')).toBe('restaurants last month');
    expect(row('Answer')).toBe('New, from the AI');
    expect(row('Model')).toBe('deepseek-flash');
    expect(row('Tokens')).toBe('1,234 in, 56 out');
    expect(row('Cost')).toBe('$0.0012');
    expect(row('Time')).toBe('2.3 s');
    expect(row('Searches')).toBe('findMerchants({"query":"sushi"}): 2 results');
    expect(within(how() ?? document.body).getByText(/"restaurants"/)).toBeInTheDocument();
    // The test answers carry no SQL text; the heading says where it goes.
    expect(within(how() ?? document.body).getByRole('heading', { name: 'The SQL' })).toBeVisible();
    expect(screen.queryByText('You have changed this view since the AI answered.')).toBeNull();

    await userEvent.selectOptions(
      screen.getByRole('combobox', { name: 'Direction' }),
      'Money in and out',
    );
    await userEvent.click(await screen.findByText('How this was answered'));
    expect(
      await screen.findByText('You have changed this view since the AI answered.'),
    ).toBeInTheDocument();
  });
});

it('says how much of the prompt came from the cache, if any did', async () => {
  open();
  const tokens = { input: 1234, output: 56, cacheRead: 7800, cacheWrite: 0 };
  replies.push(json(answer({ kind: 'query', spec: restaurants }, { tokens })));
  await askTyped('restaurants last month');
  await userEvent.click(await screen.findByText('How this was answered'));
  expect(screen.getByText('Tokens').nextElementSibling).toHaveTextContent(
    '1,234 in, 56 out; 7,800 read from the cache',
  );
});

describe('Back and Forward', () => {
  it('find the answer of the question shown, and its marks', async () => {
    open();
    const merchants: QuerySpec = { ...restaurants, view: { kind: 'list' } };
    replies.push(
      json(answer({ kind: 'query', spec: restaurants }, { model: 'deepseek-flash' })),
      json(answer({ kind: 'query', spec: merchants }, { model: 'deepseek-v4-pro' })),
    );
    await askTyped('restaurants last month');
    await waitFor(() => {
      expect(screen.getByRole('tab', { name: 'Total' })).toHaveAttribute('aria-selected', 'true');
    });
    await userEvent.clear(box());
    await askTyped('restaurant transactions');
    await waitFor(() => {
      expect(screen.getByRole('tab', { name: 'Transactions' })).toHaveAttribute(
        'aria-selected',
        'true',
      );
    });

    act(() => {
      window.history.back();
    });
    await waitFor(() => {
      expect(box()).toHaveValue('restaurants last month');
    });
    const tab = await screen.findByRole('tab', { name: 'Total', selected: true });
    expect(described(tab)).toBe('Set from your question');
    await userEvent.click(await screen.findByText('How this was answered'));
    const how = screen.getByText('How this was answered').closest('details');
    const row = (name: string) =>
      within(how ?? document.body).getByText(name).nextElementSibling?.textContent;
    expect(row('Question')).toBe('restaurants last month');
    expect(row('Model')).toBe('deepseek-flash');
    expect(screen.queryByText('You have changed this view since the AI answered.')).toBeNull();
  });
});

describe('a question that needs a choice', () => {
  it('moves the focus to its question, and applies the option chosen', async () => {
    const { steps } = open();
    const other = { ...restaurants, view: { kind: 'list' } } satisfies QuerySpec;
    replies.push(
      json(answer({ kind: 'clarify', dimension: 'merchant', options: [restaurants, other] })),
    );
    await askTyped('#clarify');
    const question = await screen.findByText('Which merchant did you mean?');
    expect(question).toHaveFocus();

    await userEvent.click(screen.getByRole('button', { name: 'Option 2' }));
    await waitFor(() => {
      expect(steps.at(-1)?.query.get('s')).toBe(encodeSpec(other));
    });
    expect(steps.at(-1)?.query.get('q')).toBe('#clarify');
    expect(screen.queryByText('Which merchant did you mean?')).toBeNull();
    expect(results()).toHaveFocus();
  });
});

describe('the notices', () => {
  it.each([
    ['off_topic', 'I can only answer questions about the transactions in this demo.'],
    ['action_request', "I can't move money or change anything. I can only look things up."],
    ['unavailable_data', "That isn't in this data. It only has transactions."],
    ['other_currency', 'Amounts in this data are in USD. Try again with USD amounts.'],
    ['unsafe', "I can't help with that."],
  ] as const)(
    'says a fixed text when the question is %s, and runs nothing',
    async (reason, text) => {
      const { steps } = open();
      const before = steps.length;
      replies.push(json(answer({ kind: 'unsupported', reason })));
      await askTyped('something');
      expect(await screen.findByRole('alert')).toHaveTextContent(text);
      expect(steps).toHaveLength(before);
    },
  );

  it.each([
    [{ error: 'ai_busy' }, 503, 'The AI is busy right now. Try again in a moment.', true],
    [{ error: 'ai_timeout' }, 504, 'The AI is busy right now. Try again in a moment.', true],
    [{ error: 'ai_refused' }, 422, 'The AI declined this question. Try rephrasing it.', false],
    [{ error: 'invalid_output' }, 502, "I couldn't turn that into a query.", false],
    [{ error: 'ai_disabled' }, 503, 'The AI is switched off right now.', false],
    [
      { error: 'budget_exhausted', period: 'day' },
      503,
      "The demo's AI budget for today is used up. Examples and filters still work.",
      false,
    ],
    [
      { error: 'budget_exhausted', period: 'month' },
      503,
      "The demo's AI budget for this month is used up.",
      false,
    ],
    [
      { error: 'rate_limited', scope: 'visitor', resetsAt: '2026-11-18T15:30:00Z' },
      429,
      "You've reached the question limit for now. Examples and filters still work. You can ask again after",
      false,
    ],
  ] as const)('says %j in an alert', async (body, status, text, canRetry) => {
    open();
    replies.push(failure(body, status));
    await askTyped('something');
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(text);
    expect(within(alert).queryByRole('button', { name: 'Try again' }) !== null).toBe(canRetry);
  });

  it('asks the same again with Retry', async () => {
    open();
    replies.push(
      failure({ error: 'ai_busy' }, 503),
      json(answer({ kind: 'query', spec: restaurants })),
    );
    await askTyped('restaurants last month');
    await userEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    await waitFor(() => {
      expect(screen.queryByRole('alert')).toBeNull();
    });
    expect(posted.map(({ body }) => body.question)).toEqual([
      'restaurants last month',
      'restaurants last month',
    ]);
  });

  it('keeps the place of the keyboard when Try again goes away', async () => {
    open();
    replies.push(failure({ error: 'ai_busy' }, 503), failure({ error: 'ai_busy' }, 503));
    await askTyped('restaurants last month');
    (await screen.findByRole('button', { name: 'Try again' })).focus();
    await userEvent.keyboard('{Enter}');
    expect(screen.getByRole('button', { name: /^Ask/ })).toHaveFocus();
    await screen.findByRole('alert');
  });

  it.each([
    [{ error: 'internal' }, 500],
    [{ error: 'invalid_request' }, 400],
    ['<html>A platform error page</html>', 502],
  ])("says that something went wrong for %j, which isn't the AI's", async (body, status) => {
    open();
    replies.push(typeof body === 'string' ? new Response(body, { status }) : json(body, status));
    await askTyped('something');
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Something went wrong on our side. Try again in a moment.');
    expect(within(alert).getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it("doesn't stay on Asking when something of ours fails", async () => {
    open();
    window.turnstile = {
      render: () => {
        throw new Error('[Cloudflare Turnstile] Invalid sitekey');
      },
      remove: () => undefined,
    };
    replies.push(json(answer({ kind: 'unsupported', reason: 'unsafe' })));
    await askTyped('something');
    // Without a token, the server has the last word.
    expect(await screen.findByRole('alert')).toHaveTextContent("I can't help with that.");
    expect(posted[0]?.body).not.toHaveProperty('token');
    expect(screen.getByRole('button', { name: 'Ask' })).toBeInTheDocument();
  });

  it("says when Lupa can't be reached", async () => {
    open();
    replies.push(new TypeError('Failed to fetch'));
    await askTyped('something');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      "Lupa couldn't be reached. Check your connection and try again.",
    );
  });
});

describe('the explanation', () => {
  const explainButton = () => screen.findByRole('button', { name: 'Explain' });
  const region = () => screen.getByRole('status', { name: 'Explanation' });

  it('streams, then announces only the finished text', async () => {
    open();
    await explainButton();
    // There from the start: a region that comes with its text may not be announced.
    expect(region()).toBeEmptyDOMElement();
    const words = explanation();
    replies.push(words.response);
    await userEvent.click(await explainButton());
    expect(posted[0]).toMatchObject({
      path: '/api/explain',
      body: { s: encodeSpec(opening), ds: 'us', locale: 'en', token: 'a-token' },
    });
    act(() => {
      words.word('You spent ');
    });
    expect(await screen.findByText('You spent')).toBeVisible();
    // The words as they come are outside the live region, which says only that they are coming.
    expect(region().textContent).toBe('Writing…');
    expect(screen.getByRole('button', { name: 'Stop' })).toBeInTheDocument();

    act(() => {
      words.done('You spent $10.00.', true);
    });
    await waitFor(() => {
      expect(region()).toHaveTextContent('You spent $10.00.');
    });
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('hides a text whose numbers could not be checked', async () => {
    open();
    const words = explanation();
    replies.push(words.response);
    await userEvent.click(await explainButton());
    act(() => {
      words.word('You spent $99.');
      words.done('You spent $99.', false);
    });
    await waitFor(() => {
      expect(region()).toHaveTextContent(
        "The explanation had a number that doesn't match the data, so it isn't shown.",
      );
    });
    expect(screen.queryByText('You spent $99.')).toBeNull();
  });

  it.each([
    ['the Stop button', () => userEvent.click(screen.getByRole('button', { name: 'Stop' }))],
    ['Escape', () => userEvent.keyboard('{Escape}')],
  ])('stops with %s, and keeps none of the text', async (_, press) => {
    open();
    const words = explanation();
    replies.push(words.response);
    const button = await explainButton();
    await userEvent.click(button);
    act(() => {
      words.word('You spent ');
    });
    await screen.findByText('You spent');
    await press();
    expect(region()).toHaveTextContent('Stopped.');
    expect(screen.queryByText('You spent')).toBeNull();
    // One button throughout, so the focus keeps its place.
    expect(button).toHaveTextContent('Try again');
  });

  it('leaves an explanation going when Escape closes a filter panel', async () => {
    open();
    const words = explanation();
    replies.push(words.response);
    await userEvent.click(await explainButton());
    act(() => {
      words.word('You spent ');
    });
    await screen.findByText('You spent');
    const period = screen.getByRole('button', { name: /^Period / });
    await userEvent.click(period);
    expect(period).toHaveAttribute('aria-expanded', 'true');
    await userEvent.keyboard('{Escape}');
    expect(period).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByText('You spent')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Stop' })).toBeInTheDocument();
    // Then Escape is the explanation's.
    await userEvent.keyboard('{Escape}');
    expect(region()).toHaveTextContent('Stopped.');
  });

  it('says so when nothing matches any more, as on a page left open past midnight', async () => {
    open();
    replies.push(failure({ error: 'no_data' }, 404));
    await userEvent.click(await explainButton());
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No transactions match this view any more. Reload the page to bring it up to date.',
    );
  });

  it("isn't offered when the AI is off", () => {
    open({ enabled: false });
    expect(screen.queryByRole('button', { name: 'Explain' })).toBeNull();
  });
});
