import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { RESULTS, type Usage } from '@/server/usage-types';

import { exampleUsage, noUsage } from '../../../test/helpers/usage';
import { renderWithIntl } from '../../../test/render';

import { StatsContent } from './stats-content';

const show = (usage: Usage | null, locale: 'en' | 'es' = 'en') =>
  renderWithIntl(<StatsContent usage={usage} />, { locale });

const plain = (text: string | null | undefined) => (text ?? '').replace(/\s/g, ' ');
const rows = (name: string) =>
  within(screen.getByRole('group', { name }))
    .getAllByRole('row')
    .map((row) => [...row.children].map((cell) => plain(cell.textContent)).join(' | '));
/** A tile's texts: its label, its value and what is under it. */
const tile = (label: string) =>
  [...(screen.getByText(label).parentElement?.children ?? [])].map((part) =>
    plain(part.textContent),
  );
const chart = (name: string) => screen.getByRole('figure', { name });
const tooltip = (name: string) => chart(name).querySelector('.shadow-lg');

/** The usage with other numbers for the last days, and the totals to match. */
function withDays(...last: Partial<Usage['days'][number]>[]): Usage {
  const days = noUsage.days.map((day, i) => ({ ...day, ...last[i - 30 + last.length] }));
  const sum = (key: 'live' | 'cache' | 'recorded') => days.reduce((all, day) => all + day[key], 0);
  const [live, cache, recorded] = [sum('live'), sum('cache'), sum('recorded')];
  const latency = days.find((day) => day.latency)?.latency ?? null;
  const questions = { live, cache, recorded, unanswered: 0, total: live + cache + recorded };
  return { ...noUsage, days, questions, latency };
}

describe('the tiles', () => {
  it('have the questions, the share that needed no new call, and the median wait', () => {
    show(exampleUsage);
    expect(tile('Questions in the last 30 days')).toEqual([
      'Questions in the last 30 days',
      '516',
      '1 got no answer',
    ]);
    expect(tile('Answered without asking the AI again')).toEqual([
      'Answered without asking the AI again',
      '67%',
      '294 from examples, 51 from earlier answers',
    ]);
    expect(tile('Median time to a new answer')).toEqual([
      'Median time to a new answer',
      '2 s',
      'over 170 answers',
    ]);
  });

  it("count the share among the answers, so that a day of failures doesn't lower it", () => {
    const usage = withDays({ live: 1, recorded: 1 });
    show({ ...usage, questions: { ...usage.questions, unanswered: 98, total: 100 } });
    expect(tile('Questions in the last 30 days').slice(1)).toEqual(['100', '98 got no answer']);
    expect(tile('Answered without asking the AI again')[1]).toBe('50%');
  });

  it('have a dash for what no question can say yet', () => {
    show(noUsage);
    expect(tile('Questions in the last 30 days')[1]).toBe('0');
    expect(tile('Answered without asking the AI again').slice(1)).toEqual(['–No data']);
    expect(tile('Median time to a new answer').slice(1)).toEqual(['–No data']);
  });
});

describe('the budget', () => {
  const meter = () => screen.getByRole('meter', { name: 'AI budget for November 2026' });
  const fill = () => meter().querySelector<HTMLElement>('[style]')?.style.width;
  const withBudget = (budget: Partial<Usage['budget']>) => {
    show({ ...exampleUsage, budget: { ...exampleUsage.budget, ...budget } });
  };

  it('is a meter with its amounts, drawn to scale', () => {
    show(exampleUsage);
    expect(meter()).toHaveAttribute('aria-valuetext', '$1.27 of $5.00');
    expect(Number(meter().getAttribute('aria-valuenow'))).toBeCloseTo(0.254);
    expect(Number.parseFloat(fill() ?? '')).toBeCloseTo(25.4);
    expect(screen.getByText('25.4% used')).toBeVisible();
  });

  it.each([
    ['available', /^Once it is used up/, null],
    ['low', /^Nearly used up/, 'text-warning'],
    ['day_exhausted', /^Today's part is used up/, 'text-warning'],
    ['month_exhausted', /^Used up until next month/, 'text-critical'],
  ] as const)('that is %s says so in words, with an icon if it matters', (state, words, color) => {
    withBudget({ state });
    const icon = screen.getByText(words).querySelector('svg');
    if (color === null) expect(icon).toBeNull();
    else expect(icon).toHaveClass(color);
  });

  it('never overflows, and never calls a first cent free', () => {
    withBudget({ usedUsd: 5.4, state: 'month_exhausted' });
    expect(fill()).toBe('100%');
    expect(meter()).toHaveAttribute('aria-valuenow', '1');
    expect(meter()).toHaveAttribute('aria-valuetext', '$5.40 of $5.00');
  });

  it('writes less than a cent out', () => {
    withBudget({ usedUsd: 0.0042 });
    expect(meter()).toHaveAttribute('aria-valuetext', '$0.0042 of $5.00');
  });

  it('that is zero is used up, not a division by zero', () => {
    withBudget({ usedUsd: 0, capUsd: 0, state: 'month_exhausted' });
    expect(meter()).toHaveAttribute('aria-valuenow', '1');
  });
});

describe('the answers per day', () => {
  const name = 'Answers per day';

  it('are columns to scale, with the kinds stacked in order and a gap between them', () => {
    show(withDays({ live: 4, cache: 2, recorded: 4 }, { recorded: 5 }));
    const parts = [...chart(name).querySelectorAll<HTMLElement>('[data-part]')];
    expect(parts.map((part) => [part.dataset.part, part.style.bottom, part.style.height])).toEqual([
      ['live', '0%', 'max(1px, 40% - 2px)'],
      ['cache', '40%', 'max(1px, 20% - 2px)'],
      ['recorded', '60%', 'max(1px, 40%)'],
      ['recorded', '0%', 'max(1px, 50%)'],
    ]);
    // Only the top of a column is round.
    expect(parts.map((part) => part.classList.contains('rounded-t-[4px]'))).toEqual([
      false,
      false,
      true,
      true,
    ]);
  });

  it('say each day in full to a screen reader, and show the same in a tooltip', async () => {
    show(exampleUsage);
    const user = userEvent.setup();
    const [mark] = within(chart(name)).getAllByRole('img').slice(-1);
    if (!mark) throw new Error('no marks');
    expect(mark).toHaveAccessibleName(
      'Nov 18 (today, so far): 8 answers. New: 3. Stored: 1. Recorded: 4.',
    );
    act(() => {
      mark.focus();
    });
    expect([...(tooltip(name)?.children ?? [])].map((line) => plain(line.textContent))).toEqual([
      '8 answers',
      'Nov 18',
      '3 New answer from the AI',
      '1 Earlier answer, stored',
      '4 Recorded example',
      'today, so far',
    ]);
    await user.keyboard('{ArrowLeft}');
    expect(tooltip(name)).toHaveTextContent('27 answers');
    expect(tooltip(name)).not.toHaveTextContent('so far');
    await user.keyboard('{Home}');
    expect(document.activeElement).toHaveAccessibleName(
      'Oct 20: 3 answers. New: 0. Stored: 0. Recorded: 3.',
    );
  });

  it('name the busiest day, unless there are several', () => {
    const { unmount } = show(exampleUsage);
    expect(chart(name)).toHaveTextContent('The busiest day was Nov 5, with 58 answers.');
    unmount();
    show(withDays({ live: 1 }, { cache: 1 }));
    expect(chart(name)).toHaveTextContent('The most in one day was 1 answer, on several days.');
  });

  it('are also a table', async () => {
    show(exampleUsage);
    await userEvent.click(within(chart(name)).getByRole('button', { name: 'Show as table' }));
    const table = rows(name);
    expect(table).toHaveLength(31);
    expect(table[0]).toBe(
      'Day | Answers | New answer from the AI | Earlier answer, stored | Recorded example',
    );
    expect(table[17]).toBe('Nov 5 | 58 | 18 | 7 | 33');
    expect(table[30]).toBe('Nov 18 (today, so far) | 8 | 3 | 1 | 4');
  });
});

describe('the time to a new answer', () => {
  const name = 'Time to a new answer';
  const lines = () =>
    [...chart(name).querySelectorAll('svg path')].map((path) => path.getAttribute('d') ?? '');
  const dots = () => chart(name).querySelectorAll('.rounded-full').length;
  const took = (p50: number, p95 = p50, answers = 3) => ({
    live: answers,
    latency: { answers, p50, p95 },
  });

  it('is two lines with a gap for days without any, and the last values in the legend', () => {
    show(withDays(took(1000, 2000), took(1000, 2000), {}, took(1000, 1500), took(500, 800)));
    // One stretch of two days, and another.
    for (const line of lines()) expect(line.match(/M/g)).toHaveLength(2);
    expect(lines()[0]).not.toBe(lines()[1]);
    const legend = within(chart(name)).getByRole('list', { name: 'Legend' });
    expect(
      within(legend)
        .getAllByRole('listitem')
        .map((item) => plain(item.textContent)),
    ).toEqual(['95% take up to0.8 s', 'Half take up to0.5 s']);
    expect(chart(name)).toHaveTextContent('on Nov 18');
    expect(dots()).toBe(2);
  });

  it('shows a day on its own as dots, since a line needs two', () => {
    show(withDays(took(1000, 2000), {}, took(1000), took(1000)));
    expect(dots()).toBe(4); // the first day's two, and the ends of the lines
  });

  it('says each day in full, also one without answers', async () => {
    show(withDays({ ...took(1900, 3400) }, { recorded: 1 }));
    const marks = within(chart(name)).getAllByRole('img');
    expect(marks.at(-2)).toHaveAccessibleName(
      'Nov 17: half took up to 1.9 s, and 95% up to 3.4 s, over 3 new answers.',
    );
    expect(marks.at(-1)).toHaveAccessibleName('Nov 18 (today, so far): no new answers.');
    act(() => {
      marks.at(-1)?.focus();
    });
    expect(tooltip(name)).toHaveTextContent('No new answersNov 18today, so far');
    await userEvent.keyboard('{ArrowLeft}');
    expect(tooltip(name)).toHaveTextContent(
      '3 new answersNov 173.4 s 95% take up to1.9 s Half take up to',
    );
  });

  it('never repeats a label of the axis when answers are quick', () => {
    show(withDays(took(4, 9)));
    const axis = [...chart(name).querySelectorAll('.translate-y-1\\/2')]
      .map((label) => label.textContent)
      .filter((label) => label !== '');
    expect(axis.length).toBeGreaterThan(2);
    expect(new Set(axis).size).toBe(axis.length);
  });

  it('gives way to a sentence when the AI gave none', () => {
    show(withDays({ recorded: 2 }));
    expect(screen.queryByRole('figure', { name })).toBeNull();
    expect(screen.getByText(/^The AI gave no new answers/)).toBeVisible();
  });

  it('is also a table, with dashes for days without any', async () => {
    show(exampleUsage);
    await userEvent.click(within(chart(name)).getByRole('button', { name: 'Show as table' }));
    expect(rows(name).slice(0, 3)).toEqual([
      'Day | New answers | Half take up to | 95% take up to',
      'Oct 20 | 0 | –No data | –No data',
      'Oct 21 | 2 | 1.9 s | 2.3 s',
    ]);
  });
});

describe('the results', () => {
  it('have what each code means, for questions and explanations', () => {
    show(exampleUsage);
    expect(rows('Results of questions and explanations').slice(0, 2)).toEqual([
      'Result | Questions | Explanations',
      'Answered with a view query | 424 | 0',
    ]);
  });

  it.each(['en', 'es'] as const)('have words for every code, in %s', (locale) => {
    const results = Object.keys(RESULTS).map((code) => ({ code, questions: 1, explanations: 0 }));
    show({ ...exampleUsage, results }, locale);
    const table = rows(
      locale === 'en'
        ? 'Results of questions and explanations'
        : 'Resultados de preguntas y explicaciones',
    ).slice(1);
    const words = table.map((row) => row.split(' | ')[0]);
    expect(new Set(words).size).toBe(Object.keys(RESULTS).length);
    expect(words.join()).not.toMatch(/Stats\.|another version|otra versión/);
  });

  it('show a code from another version as it is', () => {
    show({ ...exampleUsage, results: [{ code: 'an_old_kind', questions: 2, explanations: 0 }] });
    expect(rows('Results of questions and explanations')[1]).toBe(
      'From another version an_old_kind | 2 | 0',
    );
  });
});

describe('the page', () => {
  it('says that nobody has asked anything, instead of empty charts', () => {
    show(noUsage);
    expect(screen.getByText('Nobody has asked anything in the last 30 days.')).toBeVisible();
    expect(screen.queryByRole('figure')).toBeNull();
    expect(screen.queryByRole('heading', { name: 'What came of them' })).toBeNull();
    expect(screen.getByRole('meter')).toHaveAttribute('aria-valuetext', '$0.00 of $5.00');
  });

  it('draws no answers when every question failed, and says so', () => {
    show({
      ...noUsage,
      questions: { ...noUsage.questions, unanswered: 2, total: 2 },
      results: [{ code: 'ai_failed', questions: 2, explanations: 0 }],
    });
    expect(screen.queryByRole('figure')).toBeNull();
    expect(screen.getByText(/^None of the questions got an answer/)).toBeVisible();
    expect(rows('Results of questions and explanations')).toHaveLength(2);
  });

  it('says that the numbers could not be read', () => {
    show(null);
    expect(screen.getByRole('alert')).toHaveTextContent("These numbers can't be read right now.");
    expect(screen.queryByRole('meter')).toBeNull();
  });

  it('writes its numbers the way Spanish does', () => {
    show(exampleUsage, 'es');
    expect(tile('Respondidas sin volver a consultar a la IA')[1]).toBe('67%');
    expect(screen.getByText('25,4% usado')).toBeVisible();
    expect(plain(screen.getByRole('meter').getAttribute('aria-valuetext'))).toBe(
      'US$ 1,27 de US$ 5,00',
    );
    expect(chart('Tiempo de una respuesta nueva')).toHaveTextContent('tardó hasta 2 s');
  });
});
