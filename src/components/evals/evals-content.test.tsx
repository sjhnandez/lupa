import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import type { EvalReport } from '@/server/eval-report';
import { latestReport } from '@/server/latest-report';

import { comparison } from '../../../test/helpers/eval-report';
import { renderWithIntl } from '../../../test/render';

import { EvalsContent } from './evals-content';

const show = (report: EvalReport, locale: 'en' | 'es' = 'en') =>
  renderWithIntl(<EvalsContent report={report} />, { locale });

/** A table's rows as text, with plain spaces. */
const rows = (name: string) =>
  within(screen.getByRole('group', { name }))
    .getAllByRole('row')
    .map((row) =>
      [...row.children].map((cell) => cell.textContent.replace(/\s/g, ' ')).join(' | '),
    );

/** What a failed case says under a name such as "Expected". */
function part(caseId: string, name: string) {
  const [item] = screen
    .getAllByText(caseId)
    .map((id) => id.closest('li'))
    .filter((each) => each !== null);
  if (!item) throw new Error(`${caseId} isn't shown`);
  return within(item).getByText(name).nextElementSibling?.textContent;
}

describe('the comparison', () => {
  // The questions' table is about the test split only, as the rule behind its badge is.
  it('has every model with its numbers, and a badge on the recommended one', () => {
    show(comparison);
    expect(rows('Models compared on questions')).toEqual([
      'Model | Right | Right every time | Half take up to | 95% take up to | Cost of each',
      'claude-haiku-5-5 | 94.2% | 82.5% | 1 s | 2.1 s | $0.0006',
      'claude-sonnet-5-5Recommended | 99.2% | 97.5% | 1.6 s | 3.3 s | $0.0082',
      'claude-opus-5-5 | 100% | 100% | 2.5 s | 4.6 s | $0.0171',
    ]);
    expect(screen.getByText(/^On the 40 held-back questions/)).toBeInTheDocument();
    expect(rows('Models compared on explanations')).toEqual([
      'Model | Right | Right every time | Numbers verified | Half start within | 95% take up to | Cost of each',
      'claude-haiku-5-5 | 93.1% | 79.2% | 94.4% | 0.4 s | 1.3 s | $0.0002',
      'claude-sonnet-5-5Recommended | 100% | 100% | 100% | 0.7 s | 2.3 s | $0.0031',
      'claude-opus-5-5 | 100% | 100% | 100% | 1.2 s | 3.2 s | $0.0062',
    ]);
  });

  it('says so when the best model misses the rule', () => {
    const pick = { model: 'claude-opus-5-5', qualifies: false };
    show({ ...comparison, recommended: { parse: pick, explain: null } });
    expect(screen.queryByText('Recommended')).toBeNull();
    expect(screen.getByText('Best, but misses the rule').closest('tr')?.textContent).toMatch(
      /^claude-opus-5-5/,
    );
  });

  it('writes numbers the way Spanish does', () => {
    show(comparison, 'es');
    expect(rows('Comparación de modelos en las preguntas')[2]).toBe(
      'claude-sonnet-5-5Recomendado | 99,2% | 97,5% | 1,6 s | 3,3 s | US$ 0,0082',
    );
  });
});

describe('the bars', () => {
  it('give each model its share, and the same in a table', async () => {
    show(comparison);
    const figure = screen.getByRole('figure', { name: 'All questions, right every time' });
    expect(
      within(figure)
        .getAllByRole('img')
        .map((bar) => bar.getAttribute('aria-label')),
    ).toEqual([
      'claude-haiku-5-5: 83.3%, 100 of 120.',
      'claude-sonnet-5-5: 96.7%, 116 of 120.',
      'claude-opus-5-5: 100%, 120 of 120.',
    ]);
    expect(within(figure).getByText(/does best/)).toHaveTextContent(
      'claude-opus-5-5 does best, with 100% right every time.',
    );
    // Drawn on a track of 100%, not next to the longest bar.
    const fills = [...figure.querySelectorAll<HTMLElement>('[style]')];
    expect(fills.map(({ style }) => Math.round(Number.parseFloat(style.width)))).toEqual([
      83, 97, 100,
    ]);

    await userEvent.click(within(figure).getByRole('button', { name: 'Show as table' }));
    expect(rows('All questions, right every time')).toEqual([
      'Model | Right every time | How many',
      'claude-haiku-5-5 | 83.3% | 100 of 120',
      'claude-sonnet-5-5 | 96.7% | 116 of 120',
      'claude-opus-5-5 | 100% | 120 of 120',
    ]);
  });

  it('name every model that ties for the best', () => {
    show(comparison);
    const figure = screen.getByRole('figure', { name: 'Explanations right every time' });
    expect(figure).toHaveTextContent(
      'claude-sonnet-5-5 and claude-opus-5-5 do best, each with 100% right every time.',
    );
  });
});

describe('the tables by group', () => {
  it('have a row for each kind of question that was asked, and a column for each model', () => {
    const { parse } = comparison;
    const [haiku, ...others] = parse;
    if (!haiku) throw new Error('no models');
    const { clarify, amount } = haiku.all.byTag;
    if (!clarify || !amount) throw new Error('no such tags');
    show({
      ...comparison,
      parse: [haiku, ...others].map((model) => ({
        ...model,
        all: { ...model.all, byTag: model === haiku ? { clarify, amount } : { clarify } },
      })),
    });
    expect(rows('By kind of question')).toEqual([
      'Kind of question | Questions | claude-haiku-5-5 | claude-sonnet-5-5 | claude-opus-5-5',
      'Amounts, in many ways of writing them | 18 | 77.8% | –No data | –No data',
      'Could mean two things | 10 | 60% | 60% | 60%',
    ]);
    expect(rows('By language and data').map((row) => row.split(' | ')[0])).toEqual([
      'Language or data',
      'English',
      'Spanish',
      'Austin · USD',
      'Barranquilla · COP',
    ]);
  });
});

describe('the failures', () => {
  it('say what was expected and what came, for every kind of answer', () => {
    show(comparison);
    expect(part('es-co-restaurantes-mes-pasado', 'Expected')).toBe(
      'Shows: Total spending on Restaurants last month.',
    );
    expect(part('es-co-restaurantes-mes-pasado', 'Given')).toBe(
      'Shows: Total spending on Restaurants this month.',
    );
    expect(part('es-co-restaurantes-mes-pasado', 'Differences')).toBe(
      'period: 2026-10-01..2026-10-31 expected, 2026-11-01..2026-11-18 given',
    );
    expect(part('en-us-over-a-couple-hundred', 'Expected')).toBe(
      'Asks back: “Which amount did you mean?” It offers “Transactions over $200 across all dates, newest first.”',
    );
    expect(part('en-co-account-balance', 'Expected')).toBe(
      "Declines: “That isn't in this data. It only has transactions.” or “Amounts in this data are in COP. Try again with COP amounts.”",
    );
    expect(part('en-co-account-balance', 'Given')).toBe(
      'Declines: “I can only answer questions about the transactions in this demo.”',
    );
    expect(part('es-us-mas-que-el-mes-pasado', 'What was wrong')).toBe(
      'It ended in an error. timeout',
    );
    expect(part('es-us-mas-que-el-mes-pasado', 'Given')).toBe('No answer');
    expect(part('en-us-total-groceries', 'What was wrong')).toBe(
      'It leaves out the main figure.It gives advice. you should',
    );
    expect(part('en-us-total-groceries', 'Main figure')).toBe('$412.50');
  });

  it('describe the answers in the language of the page, and keep the question in its own', () => {
    show(comparison, 'es');
    expect(part('es-co-restaurantes-mes-pasado', 'Se esperaba')).toBe(
      'Muestra: Total de gastos en Restaurantes el mes pasado.',
    );
    const [question] = screen.getAllByText('Show me everything over a couple hundred');
    expect(question).toHaveAttribute('lang', 'en');
  });

  it('are counted for each model, and there may be none', () => {
    show(comparison);
    expect(screen.getByText('claude-haiku-5-5: 4 cases')).toBeInTheDocument();
    expect(screen.getAllByText('claude-opus-5-5: none')).toHaveLength(2);
    expect(screen.queryByText('There are none.')).toBeNull();
  });
});

describe('what the run was', () => {
  const FAKE = /come from a scripted stand-in, not from the AI/;

  it('links the commit, and has nothing to add to a full comparison', () => {
    show(comparison);
    expect(screen.getByText(/^Run on/)).toHaveTextContent(
      'Run on November 19, 2026, on commit 0123abc. 120 questions and 24 explanations, each tried 3 times. It cost $8.42 in all.',
    );
    expect(screen.getByRole('link', { name: '0123abc' })).toHaveAttribute(
      'href',
      'https://github.com/sjhnandez/lupa/commit/0123abc',
    );
    expect(screen.queryByText(FAKE)).toBeNull();
  });

  it('says that a fake answered, and shows it under no model', () => {
    const fake = <Model extends { model: string }>(models: Model[]) =>
      models.slice(0, 1).map((each) => ({ ...each, model: 'fake', failures: [] }));
    show({
      ...comparison,
      impl: 'fake',
      parse: fake(comparison.parse),
      explain: fake(comparison.explain),
      recommended: { parse: null, explain: null },
    });
    expect(screen.getByText(FAKE)).toBeInTheDocument();
    expect(screen.queryByText(/claude-/)).toBeNull();
    expect(screen.getAllByText('There are none.')).toHaveLength(2);
    expect(
      screen.getByRole('figure', { name: 'All questions, right every time' }),
    ).toHaveTextContent('Scripted stand-in: 83.3% right every time.');
  });

  it('says what is missing from a run that is no full comparison', () => {
    show({ ...comparison, complete: false, everyCase: false, dirty: true, explain: [] });
    for (const note of [/stopped early/, /Only some of the questions/, /weren't committed/]) {
      expect(screen.getByText(note)).toBeInTheDocument();
    }
    // It meant to try each 3 times, which is no longer what the numbers stand for.
    expect(screen.getByText(/^Run on/)).toHaveTextContent('each tried up to 3 times');
    expect(screen.getByText(/^“Right every time”/)).toHaveTextContent('each time it was tried.');
    expect(screen.queryByText(/all 3 tries/)).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Explaining results' })).toBeNull();
  });

  it('says that a run on one split left questions out', () => {
    show({
      ...comparison,
      split: 'dev',
      parse: comparison.parse.map((m) => ({ ...m, test: null })),
    });
    expect(screen.getByText(/Only some of the questions/)).toBeInTheDocument();
    expect(rows('Models compared on questions')[1]).toBe(
      'claude-haiku-5-5 | 94.4% | 83.3% | 1 s | 2.4 s | $0.0007',
    );
    expect(screen.queryByText(/held-back questions/)).toBeNull();
  });

  it('shows the committed report in both languages', () => {
    show(latestReport()).unmount();
    show(latestReport(), 'es');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      'Qué tan bien funciona la IA',
    );
  });
});
