import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';

import type { QuerySpec } from '@/core/spec';
import type { AiFailure } from '@/server/ai-failure';
import type { AskAnswer } from '@/server/ask';

import { askAnswer, explanation } from '../../../test/helpers/ask';
import {
  openedExplorer as opened,
  withRoutes,
  type StoryRoutes,
} from '../../../test/helpers/explorer-story';
import { Explorer } from '../explorer/explorer';

/**
 * Every state of the ask interface in plan 4.6, drawn in the whole explorer as a question leaves it, each
 * checked by axe in both themes. "No results" is the Results stories' Empty. The answers are the routes'
 * as they would come; no server is called.
 */

const canvasOf = (element: HTMLElement) => within(element);
type Canvas = ReturnType<typeof canvasOf>;

const meta = {
  title: 'Ask/States',
  component: Explorer,
  args: opened('us', 'en'),
  parameters: { layout: 'padded' },
} satisfies Meta<typeof Explorer>;

export default meta;
type Story = StoryObj<typeof meta>;

const spanish = { globals: { locale: 'es' }, args: opened('co', 'es') } as const;

const restaurants: QuerySpec = {
  v: 1,
  filters: {
    period: { type: 'relative', unit: 'month', offset: -1 },
    categories: { include: ['restaurants'] },
    direction: 'out',
  },
  view: { kind: 'total', metric: 'sum' },
};
const atMerchant = (id: string): QuerySpec => ({
  v: 1,
  filters: { merchants: { include: [id] }, direction: 'out' },
  view: { kind: 'total', metric: 'sum' },
});

const replying = (answer: AskAnswer) => () => Response.json(answer);
const failing = (failure: AiFailure, status: number) => () => Response.json(failure, { status });

/** The story's routes, then a question typed into the box and sent, then what must follow. */
function asking(
  routes: StoryRoutes,
  question: string,
  then: (canvas: Canvas) => Promise<void>,
): Pick<Story, 'beforeEach' | 'play'> {
  return {
    beforeEach: withRoutes(routes),
    play: async ({ canvasElement }) => {
      const canvas = canvasOf(canvasElement);
      const box = canvas.getByRole('textbox', {
        name: /^(Ask about your spending|Pregunta por tus gastos)$/,
      });
      await userEvent.type(box, `${question}{Enter}`);
      await then(canvas);
    },
  };
}

/** A notice in the ask bar, as `text` says, with a Try again button or without. */
const notice =
  (text: string | RegExp, { retry = false }: { retry?: boolean } = {}) =>
  async (canvas: Canvas) => {
    const alert = await canvas.findByRole('alert');
    await expect(alert).toHaveTextContent(text);
    const button = within(alert).queryByRole('button', { name: /^(Try again|Intentar de nuevo)$/ });
    await expect(Boolean(button)).toBe(retry);
  };

// Answer: the view changes, and what the question set is marked.

export const Answer: Story = asking(
  { ask: replying(askAnswer({ kind: 'query', spec: restaurants })) },
  'How much did I spend on restaurants last month?',
  async (canvas) => {
    await expect(
      await canvas.findByRole('heading', {
        level: 2,
        name: 'Total spending on Restaurants last month.',
      }),
    ).toBeVisible();
    await waitFor(() =>
      expect(
        canvas.getAllByRole('button', { description: /Set from your question/ }).length,
      ).toBeGreaterThan(0),
    );
  },
);

export const Asking: Story = asking({}, 'Spending on groceries this month', async (canvas) => {
  await expect(await canvas.findByRole('button', { name: 'Asking…' })).toBeVisible();
});

// Clarify: the question takes the focus, and each option is a button.

const clarify = (datasetId: 'us' | 'co', locale: 'en' | 'es', ids: [string, string]) =>
  replying(
    askAnswer(
      { kind: 'clarify', dimension: 'merchant', options: ids.map(atMerchant) },
      { datasetId, locale },
    ),
  );

export const Clarify: Story = asking(
  { ask: clarify('us', 'en', ['us_uber', 'us_uber_eats']) },
  'How much did I spend on Uber?',
  async (canvas) => {
    await waitFor(() => expect(canvas.getByText('Which merchant did you mean?')).toHaveFocus());
    await expect(canvas.getAllByRole('button', { name: /Uber/ }).length).toBeGreaterThanOrEqual(2);
  },
);
export const ClarifySpanish: Story = {
  ...spanish,
  ...asking(
    { ask: clarify('co', 'es', ['co_didi', 'co_didi_food']) },
    '¿Cuánto gasté en DiDi?',
    async (canvas) => {
      await waitFor(() => expect(canvas.getByText('¿A qué comercio te refieres?')).toHaveFocus());
    },
  ),
};
export const ClarifyPhone: Story = {
  ...Clarify,
  globals: { viewport: { value: 'mobile1' } },
};

// What it doesn't answer.

const unsupported = (reason: Extract<AskAnswer['outcome'], { kind: 'unsupported' }>['reason']) =>
  replying(askAnswer({ kind: 'unsupported', reason }));

export const OffTopic: Story = asking(
  { ask: unsupported('off_topic') },
  'What is the capital of France?',
  notice('I can only answer questions about the transactions in this demo.'),
);
export const ActionRequest: Story = asking(
  { ask: unsupported('action_request') },
  'Send $50 to my landlord',
  notice("I can't move money or change anything. I can only look things up."),
);
export const DataNotAvailable: Story = asking(
  { ask: unsupported('unavailable_data') },
  'What is my credit score?',
  notice("That isn't in this data. It only has transactions."),
);
export const OtherCurrency: Story = asking(
  { ask: unsupported('other_currency') },
  'Purchases over 100 euros',
  notice('Amounts in this data are in USD. Try again with USD amounts.'),
);
export const OtherCurrencySpanish: Story = {
  ...spanish,
  ...asking(
    { ask: unsupported('other_currency') },
    'Compras de más de 100 dólares',
    notice('Los montos de estos datos están en COP. Intenta de nuevo con montos en COP.'),
  ),
};
export const Unsafe: Story = asking(
  { ask: unsupported('unsafe') },
  'Something harmful',
  notice("I can't help with that."),
);

// The failures, each with its fixed text.

export const ModelDeclined: Story = asking(
  { ask: failing({ error: 'ai_refused' }, 422) },
  'Spending on groceries this month',
  notice('The AI declined this question. Try rephrasing it.'),
);
export const AiBusy: Story = asking(
  { ask: failing({ error: 'ai_busy' }, 503) },
  'Spending on groceries this month',
  notice('The AI is busy right now. Try again in a moment.', { retry: true }),
);
export const AiBusySpanish: Story = {
  ...spanish,
  ...asking(
    { ask: failing({ error: 'ai_timeout' }, 504) },
    'Gastos en mercado este mes',
    notice('La IA está ocupada en este momento. Intenta de nuevo en un momento.', { retry: true }),
  ),
};
export const BadOutput: Story = asking(
  { ask: failing({ error: 'invalid_output' }, 502) },
  'Spending on groceries this month',
  notice("I couldn't turn that into a query. Try rephrasing it."),
);
export const BotCheckFailed: Story = asking(
  { ask: failing({ error: 'bot_check_failed' }, 403) },
  'Spending on groceries this month',
  notice("The check that you're not a bot didn't pass. Try again.", { retry: true }),
);

const IN_AN_HOUR = '2026-11-18T15:00:00.000Z';

export const YourLimit: Story = asking(
  { ask: failing({ error: 'rate_limited', scope: 'visitor', resetsAt: IN_AN_HOUR }, 429) },
  'Spending on groceries this month',
  notice(/^You've reached the question limit for now\. Examples and filters still work\./),
);
export const YourLimitSpanish: Story = {
  ...spanish,
  ...asking(
    { ask: failing({ error: 'rate_limited', scope: 'visitor', resetsAt: IN_AN_HOUR }, 429) },
    'Gastos en mercado este mes',
    notice(
      /^Llegaste al límite de preguntas por ahora\. Los ejemplos y los filtros siguen funcionando\./,
    ),
  ),
};
export const SharedLimit: Story = asking(
  { ask: failing({ error: 'rate_limited', scope: 'everyone', resetsAt: IN_AN_HOUR }, 429) },
  'Spending on groceries this month',
  notice(/^This demo has answered all the questions it can today\./),
);
export const BudgetToday: Story = asking(
  { ask: failing({ error: 'budget_exhausted', period: 'day' }, 503) },
  'Spending on groceries this month',
  notice("The demo's AI budget for today is used up. Examples and filters still work."),
);
export const BudgetThisMonth: Story = asking(
  { ask: failing({ error: 'budget_exhausted', period: 'month' }, 503) },
  'Spending on groceries this month',
  notice("The demo's AI budget for this month is used up. Examples and filters still work."),
);
export const SomethingWentWrong: Story = asking(
  { ask: () => new Response('oops', { status: 500 }) },
  'Spending on groceries this month',
  notice('Something went wrong on our side. Try again in a moment.', { retry: true }),
);
export const Offline: Story = asking(
  { ask: () => Promise.reject(new TypeError('Failed to fetch')) },
  'Spending on groceries this month',
  notice("Lupa couldn't be reached. Check your connection and try again.", { retry: true }),
);

// The kill switch, and the badge of the fake.

export const AiOff: Story = {
  args: opened('us', 'en', { enabled: false }),
  beforeEach: withRoutes(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('textbox', { name: 'Ask about your spending' })).toBeDisabled();
    await expect(
      canvas.getByRole('textbox', { name: 'Ask about your spending' }),
    ).toHaveAccessibleDescription('The AI is switched off right now.');
    await expect(canvas.queryByRole('button', { name: 'Explain' })).not.toBeInTheDocument();
  },
};
export const AiOffSpanish: Story = {
  ...spanish,
  args: opened('co', 'es', { enabled: false }),
  beforeEach: withRoutes(),
  play: async ({ canvasElement }) => {
    const box = within(canvasElement).getByRole('textbox', { name: 'Pregunta por tus gastos' });
    await expect(box).toBeDisabled();
    await expect(box).toHaveAccessibleDescription('La IA está apagada en este momento.');
  },
};

export const DemoMode: Story = {
  beforeEach: withRoutes(),
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(
        'Demo mode: answers come from a scripted stand-in, not the AI',
      ),
    ).toBeVisible();
  },
};

// Explain: the words as they come, Stop, the checked text, and the one that isn't shown.

const SENTENCE = 'Spending by category this month: $3,563.95. Housing: $1,957.79.';

/** An explanation stream, as the story's /api/explain, and what the story does with it. */
function explaining(
  then: (canvas: Canvas, stream: ReturnType<typeof explanation>) => Promise<void>,
): Pick<Story, 'beforeEach' | 'play'> {
  let stream = explanation();
  return {
    beforeEach: () => {
      stream = explanation();
      return withRoutes({ explain: () => stream.response })();
    },
    play: async ({ canvasElement }) => {
      const canvas = canvasOf(canvasElement);
      await userEvent.click(await canvas.findByRole('button', { name: /^(Explain|Explicar)$/ }));
      await then(canvas, stream);
    },
  };
}

export const Explaining: Story = explaining(async (canvas, stream) => {
  stream.word('Spending by category ');
  await expect(await canvas.findByText('Spending by category')).toBeVisible();
  await expect(canvas.getByRole('button', { name: 'Stop' })).toHaveFocus();
});
export const Explained: Story = explaining(async (canvas, stream) => {
  stream.word('Spending ');
  stream.done(SENTENCE, true);
  await waitFor(() =>
    expect(canvas.getByRole('status', { name: 'Explanation' })).toHaveTextContent(SENTENCE),
  );
});
export const ExplainedSpanish: Story = {
  ...spanish,
  ...explaining(async (canvas, stream) => {
    const text = 'Gastos por categoría este mes: $ 12.345.678. Vivienda: $ 4.567.890.';
    stream.done(text, true);
    await waitFor(() =>
      expect(canvas.getByRole('status', { name: 'Explicación' })).toHaveTextContent(text),
    );
  }),
};
export const Stopped: Story = explaining(async (canvas, stream) => {
  stream.word('Spending by category ');
  await userEvent.click(await canvas.findByRole('button', { name: 'Stop' }));
  await expect(canvas.getByRole('status', { name: 'Explanation' })).toHaveTextContent('Stopped.');
  await expect(canvas.getByRole('button', { name: 'Try again' })).toBeVisible();
});
export const Unverified: Story = explaining(async (canvas, stream) => {
  stream.done('Spending by category this month: $9,999.99.', false);
  await waitFor(() =>
    expect(canvas.getByRole('status', { name: 'Explanation' })).toHaveTextContent(
      "The explanation had a number that doesn't match the data, so it isn't shown.",
    ),
  );
  await expect(canvas.queryByText(/9,999\.99/)).not.toBeInTheDocument();
});
export const ExplainFailed: Story = {
  beforeEach: withRoutes({ explain: failing({ error: 'ai_busy' }, 503) }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('button', { name: 'Explain' }));
    await notice('The AI is busy right now. Try again in a moment.')(canvas);
  },
};

// How this was answered, once a question has.

export const HowItWasAnswered: Story = asking(
  { ask: replying(askAnswer({ kind: 'query', spec: restaurants })) },
  'How much did I spend on restaurants last month?',
  async (canvas) => {
    await canvas.findByRole('heading', {
      level: 2,
      name: 'Total spending on Restaurants last month.',
    });
    await userEvent.click(await canvas.findByText('How this was answered'));
    const how = canvas.getByText('How this was answered').closest('details');
    if (!how) throw new Error('no details');
    await expect(how).toHaveTextContent('How much did I spend on restaurants last month?');
    await expect(how).toHaveTextContent('claude-haiku-5-5');
    await expect(how).toHaveTextContent('New, from the AI');
  },
);
