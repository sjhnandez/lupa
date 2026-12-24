import { existsSync, globSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { getTableColumns } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { parse as parseYaml } from 'yaml';
import { z } from 'zod';

import { ABORT_MS, EXPLAIN_LIMITS, PARSE_LIMITS } from '@/ai-contract/checks';
import { AI_ERROR_CODES } from '@/ai-contract/errors';
import { ParseOutcomeSchema } from '@/ai-contract/schemas';
import { describeSpec } from '@/core/describe';
import { must } from '@/core/must';
import { alignComparison, monthPeriod, resolvePeriod } from '@/core/period';
import { PRICES } from '@/core/pricing';
import { PeriodSchema, QuerySpecSchema, type Period, type QuerySpec } from '@/core/spec';
import { validateSpec } from '@/core/validate';
import {
  CATALOGS,
  CATEGORIES,
  DATASET_IDS,
  describeDataset,
  LONG_TAIL,
  PARENT_IDS,
  periodContext,
  specCatalog,
  type DatasetId,
} from '@/data/catalog';
import { examples as exampleQuestions } from '@/data/examples';
import { PROFILES } from '@/data/generator/profiles';
import { aiRequests } from '@/db/schema';
import { aiConfig } from '@/server/ai-config';
import { failed, failureFor } from '@/server/ai-failure';
import { catalogContext } from '@/server/catalog-context';
import { PARSE_TAGS, SPLITS, type EvalReport } from '@/server/eval-report';

import { loadExplainCases, loadParseCases, ParseCaseSchema } from '../evals/cases';
import { planJobs, selectCases } from '../scripts/eval-lib';
import { readOptions, USAGE } from '../scripts/eval-options';
import { comparison } from './helpers/eval-report';

/** The documents that describe the code, checked against it. */

const ROOT = join(import.meta.dirname, '..');
const read = (path: string) => readFileSync(join(ROOT, path), 'utf8');

/** The rows of every table whose header starts with these cells, as trimmed cells. */
function tables(markdown: string, ...header: string[]): string[][] {
  const rows: string[][] = [];
  let inside = false;
  for (const line of markdown.split('\n')) {
    if (!line.startsWith('|')) {
      inside = false;
      continue;
    }
    const cells = line
      .slice(1, line.lastIndexOf('|'))
      .split('|')
      .map((cell) => cell.trim());
    if (inside) {
      if (!/^:?-+:?$/.test(cells[0] ?? '')) rows.push(cells);
    } else inside = header.every((name, i) => cells[i] === name);
  }
  return rows;
}

const code = (cell = '') => /^`(.*)`$/.exec(cell)?.[1] ?? cell;

describe('docs/interpretation-rules.md', () => {
  const text = read('docs/interpretation-rules.md');
  const TODAY = '2026-12-16';

  it('gives its examples on a Wednesday, as it says', () => {
    expect(text).toContain('today is Wednesday 16 December 2026');
    expect(new Date(`${TODAY}T12:00:00Z`).getUTCDay()).toBe(3);
  });

  const periods = tables(text, 'English', 'Spanish', 'Period', 'Dates');
  it.each(periods)('"%s" / "%s" covers the dates it says', (_en, _es, json, dates) => {
    const period = PeriodSchema.parse(JSON.parse(code(json)));
    for (const id of DATASET_IDS) {
      const own = new RegExp(`\`${id}\`: ([^<]*)`).exec(dates)?.[1];
      const { from, to } = resolvePeriod(period, periodContext(id, TODAY));
      expect(`${from} to ${to}`, id).toBe((own ?? dates).trim());
    }
  });

  const filters = tables(text, 'English', 'Spanish', 'Filters');
  const views = tables(text, 'English', 'Spanish', 'View');

  it('has its tables where the checks look for them', () => {
    expect(periods.length).toBeGreaterThanOrEqual(20);
    expect(filters.length).toBeGreaterThanOrEqual(12);
    expect(views.length).toBeGreaterThanOrEqual(13);
  });

  /** The filters or view in the text, as a whole spec, must be valid for one of the datasets. */
  const expectValid = (piece: object) => {
    const spec =
      'kind' in piece
        ? { v: 1, filters: {}, view: piece }
        : { v: 1, filters: piece, view: { kind: 'list' } };
    const results = DATASET_IDS.map((id) => validateSpec(spec, specCatalog(id)));
    expect(
      results.some((r) => r.ok),
      JSON.stringify(results),
    ).toBe(true);
  };

  it.each([...filters, ...views])('"%s" / "%s" is valid', (_en, _es, json) => {
    expectValid(JSON.parse(code(json)) as object);
  });

  it('takes a month with no year as the most recent that has started', () => {
    const row = (phrase: string) =>
      JSON.parse(code(periods.find(([en]) => en === phrase)?.[2])) as unknown;
    expect(row('in August')).toEqual(monthPeriod(8, { today: TODAY }, 'in'));
    expect(row('since August')).toEqual(monthPeriod(8, { today: TODAY }, 'since'));
    expect(text.replace(/\s+/g, ' ')).toContain(
      'On 3 January 2026, "in December" is December 2025, and "in January" is January 2026',
    );
    const from = (month: number) => monthPeriod(month, { today: '2026-01-03' }, 'in');
    expect(from(12)).toMatchObject({ from: '2025-12-01' });
    expect(from(1)).toMatchObject({ from: '2026-01-01' });
  });

  it('uses valid JSON and real ids in the running text', () => {
    const prose = text.replace(/```[\s\S]*?```/g, '').replace(/^\|.*$/gm, '');
    const pieces = [...prose.matchAll(/`(\{[^`]*\})`/g)].map(
      (m) => JSON.parse(m[1] ?? '') as object,
    );
    expect(pieces.length).toBeGreaterThan(10);
    for (const piece of pieces) expectValid(piece);
  });

  it('cuts both sides of a comparison as it says', () => {
    const byPhrase: Record<string, Period> = {
      'this month': { type: 'relative', unit: 'month', offset: 0, toDate: true },
      'last month': { type: 'relative', unit: 'month', offset: -1 },
      'the month before': { type: 'relative', unit: 'month', offset: -2 },
      'this year': { type: 'relative', unit: 'year', offset: 0, toDate: true },
      'last year': { type: 'relative', unit: 'year', offset: -1 },
    };
    const rows = tables(text, 'Question', 'First period', 'Compared with');
    expect(rows).toHaveLength(3);
    for (const [question = '', first, second] of rows) {
      const [main, other] = (question.split(/ \/ | †/)[0] ?? '')
        .split(' vs ')
        .map((p) => byPhrase[p]);
      if (!main || !other) throw new Error(`Unknown periods: ${question}`);
      for (const id of DATASET_IDS) {
        const { main: a, comparison: b } = alignComparison(main, other, periodContext(id, TODAY));
        expect([a, b].map((r) => r && `${r.from} to ${r.to}`)).toEqual([first, second]);
      }
    }
  });

  describe('the twelve example questions', () => {
    const sections = text
      .slice(text.indexOf('## The twelve example questions'))
      .split(/^### /m)
      .slice(1);
    const examples = sections.flatMap((section) => {
      const title = section.slice(0, section.indexOf('\n'));
      const fences = [...section.matchAll(/```json ([a-z ]+)\n([\s\S]*?)```\n+((?:>.*\n)+)/g)];
      return fences.flatMap(([, ids = '', json = '', quote = '']) => {
        const sentences = quote
          .split(/^>\s*$/m)
          .map((part) => part.replace(/^> ?/gm, '').replace(/\s+/g, ' ').trim());
        return ids
          .trim()
          .split(' ')
          .map((id, i) => ({ title, id: id as DatasetId, json, sentence: sentences[i] }));
      });
    });

    it('are twelve, each for both datasets', () => {
      expect(sections).toHaveLength(12);
      expect(examples.map((e) => e.id)).toEqual(sections.flatMap(() => ['us', 'co']));
    });

    it.each(examples)(
      '$title ($id) is valid and reads as it says',
      ({ title, id, json, sentence }) => {
        const result = validateSpec(JSON.parse(json), specCatalog(id));
        if (!result.ok) throw new Error(JSON.stringify(result.errors));
        const spec: QuerySpec = result.spec;
        const locale = id === 'co' ? 'es' : 'en';
        const example = exampleQuestions(id, locale, TODAY).find(
          (e) => e.question === title.replace(/^\d+\. /, '').split(' / ')[id === 'co' ? 1 : 0],
        );
        expect(example?.spec, `the app's example ${title}`).toEqual(spec);
        const shown = describeSpec(spec, locale, describeDataset(id)).sentence;
        expect(shown.replace(/\s+/g, ' ')).toBe(sentence);
      },
    );
  });
});

describe('docs/data.md', () => {
  const text = read('docs/data.md');

  it('lists every category under its parent', () => {
    const rows = tables(text, 'Parent', 'Children').map(([parent, children]) => [
      code(parent),
      (children ?? '').split(', ').map(code),
    ]);
    expect(rows).toEqual(
      PARENT_IDS.map((id) => [id, CATEGORIES.filter((c) => c.parentId === id).map((c) => c.id)]),
    );
  });

  it('counts the merchants', () => {
    for (const id of DATASET_IDS) {
      expect(text).toContain(`${String(CATALOGS[id].merchants.length)} for \`${id}\``);
      expect(LONG_TAIL[id]).toHaveLength(500);
      expect(LONG_TAIL[id].filter((m) => m.area === 'trip')).toHaveLength(16);
    }
    expect(text).toContain('500 small shops per dataset');
  });

  it("puts every monthly charge on the profile's day", () => {
    const rows = new Map(
      tables(text, 'Day', 'Austin', 'Barranquilla').map(([day = '', us = '', co = '']) => [
        day,
        { us, co },
      ]),
    );
    for (const id of DATASET_IDS) {
      const p = PROFILES[id];
      const name = (slug: string) =>
        CATALOGS[id].merchants.find((m) => m.id === `${id}_${slug}`)?.name ?? slug;
      const expected = [
        ['1', p.rent.merchant],
        ...(p.rentTax ? [['1', p.rentTax.merchant]] : []),
        ...[...p.bills, ...p.streaming].map((b) => [String(b.day), b.merchant]),
        [String(p.savings.day), p.savings.merchant],
        [String(p.cardPayment.day), p.cardPayment.merchant],
        ...p.utilities.map((u) => ['One day from 5 to 10', u.merchant]),
        ['Last', p.interest.merchant],
        ...(p.monthlyFee ? [['Last', p.monthlyFee.merchant]] : []),
      ];
      for (const [day = '', slug = ''] of expected) {
        expect(rows.get(day)?.[id], `${id}, day ${day}`).toContain(name(slug));
      }
      const listed = [...rows.values()].flatMap((row) => row[id].split(', ').filter(Boolean));
      expect(listed, id).toHaveLength(expected.length);
    }
  });

  it('names tests that exist for what is always true', () => {
    const source = read('src/data/generator/generate.test.ts');
    const rows = tables(text, 'Guarantee');
    expect(rows.length).toBeGreaterThan(10);
    for (const [guarantee, name] of rows) expect(source, guarantee).toContain(code(name));
    expect(source).toContain('matches a fingerprint of the output');
  });
});

/** What the structured-output limits count in a schema (docs/ai-contract.md). */
function schemaCounts(schema: z.ZodType) {
  const counts = { optional: 0, unions: 0, bounds: 0, oneOf: false };
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }
    if (typeof node !== 'object' || node === null) return;
    const required = new Set(
      'required' in node && Array.isArray(node.required) ? node.required : [],
    );
    if ('properties' in node && typeof node.properties === 'object' && node.properties !== null) {
      counts.optional += Object.keys(node.properties).filter((key) => !required.has(key)).length;
    }
    if ('anyOf' in node || 'oneOf' in node || ('type' in node && Array.isArray(node.type))) {
      counts.unions += 1;
    }
    if ('oneOf' in node) counts.oneOf = true;
    const bounds = ['minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum', 'multipleOf'];
    counts.bounds += bounds.filter((key) => key in node).length;
    Object.values(node).forEach(walk);
  };
  walk(z.toJSONSchema(schema, { io: 'input' }));
  return counts;
}

describe('docs/ai-contract.md', () => {
  const text = read('docs/ai-contract.md');

  it('names every field of the context', () => {
    const fields = tables(text, 'Field', 'What it holds').map(([field]) => code(field));
    expect(fields).toEqual(Object.keys(catalogContext('us', 'en', '2026-11-18')));
  });

  it('gives the limits that checks.ts holds a module to', () => {
    const constants = new Map<string, number>([
      ['ABORT_MS', ABORT_MS],
      ...Object.entries(PARSE_LIMITS).map(
        ([key, value]) => [`PARSE_LIMITS.${key}`, value] as const,
      ),
      ...Object.entries(EXPLAIN_LIMITS).map(
        ([key, value]) => [`EXPLAIN_LIMITS.${key}`, value] as const,
      ),
    ]);
    const rows = tables(text, 'Limit', 'Value', 'Constant');
    expect(rows.map(([, , constant]) => code(constant)).sort()).toEqual(
      [...constants.keys()].sort(),
    );
    for (const [limit, value, constant] of rows) {
      expect(constants.get(code(constant)), limit).toBe(Number(value));
    }
  });

  it('lists every error code with the response the routes give it', () => {
    const rows = tables(text, 'AiError', 'When', 'Response');
    expect(rows.map(([error]) => code(error))).toEqual([...AI_ERROR_CODES]);
    for (const [index, aiError] of AI_ERROR_CODES.entries()) {
      const failure = failureFor(aiError);
      const response = `${String(failed(failure).status)} \`${failure.error}\``;
      expect(rows[index]?.[2], aiError).toBe(response);
    }
  });

  it('prices the models as pricing.ts charges them', () => {
    const rows = tables(text, 'Model', 'Input', 'Output', 'Cache reads', 'Cache writes');
    expect(
      Object.fromEntries(rows.map(([model = '', ...usd]) => [code(model), usd.map(Number)])),
    ).toEqual(
      Object.fromEntries(
        Object.entries(PRICES).map(([model, p]) => [
          model,
          [p.input, p.output, p.cacheRead, p.cacheWrite],
        ]),
      ),
    );
  });

  it('measures the contract schemas as they are', () => {
    const outcome = schemaCounts(ParseOutcomeSchema.shape.result);
    const spec = schemaCounts(QuerySpecSchema);
    expect(text).toContain(
      `has ${String(outcome.optional)} optional properties, ${String(outcome.unions)} unions, ` +
        `${outcome.oneOf ? '`oneOf`' : 'no `oneOf`'} and ${String(outcome.bounds)} numeric bounds`,
    );
    expect(text).toContain(`\`QuerySpecSchema\` has ${String(spec.optional)} optional properties`);
  });
});

describe('docs/evals.md', () => {
  const text = read('docs/evals.md');
  const cases = { parse: loadParseCases(), explain: loadExplainCases() };
  const options = (command: string) =>
    readOptions(command.trim().split(/\s+/).slice(2), PARSE_TAGS, () => false);
  /** What a command should cost before there is a report, as the document writes it. */
  const cost = (command: string) => {
    const asked = options(command);
    const jobs = planJobs(selectCases(cases, asked), asked, null);
    return `USD ${jobs.reduce((sum, { usd }) => sum + usd, 0).toFixed(2)}`;
  };

  it('gives the number of cases in each split', () => {
    const rows = tables(text, 'Split', 'Cases').map(([split, count]) => [code(split), count]);
    expect(rows).toEqual(
      SPLITS.map((split) => {
        const [parse, explain] = [cases.parse, cases.explain].map(
          (all) => all.filter((each) => each.split === split).length,
        );
        return [split, `${String(parse)} parse, ${String(explain)} explain`];
      }),
    );
    expect(text).toContain(`| \`parse\`   | ${String(cases.parse.length)}: `);
    expect(text).toContain(`| \`explain\` | ${String(cases.explain.length)}: `);
  });

  it('lists every flag, and only those', () => {
    const flags = tables(text, 'Flag', 'Default').map(
      ([flag]) => /--[a-z-]+/.exec(code(flag))?.[0],
    );
    expect(flags.toSorted()).toEqual([...new Set(USAGE.match(/--[a-z-]+/g))].toSorted());
  });

  it('gives commands that work', () => {
    const commands = text.match(/^pnpm eval[^#\n]*/gm) ?? [];
    expect(commands.map((command) => options(command).impl)).toEqual(['fake', 'real', 'real']);
  });

  it('gives a command whose report lets the monthly check start', () => {
    const commands = text.match(/^pnpm eval --impl real[^#\n]*/gm) ?? [];
    const { parse, explain } = comparison;
    /** What the check expects to cost after a report on these models, where a question costs a cent. */
    const costAfter = (models: readonly string[]) => {
      const cent = <T extends { model: string; all: { meanUsd: number } }>(each: T) => ({
        ...each,
        all: { ...each.all, meanUsd: 0.01 },
      });
      const last: EvalReport = {
        ...comparison,
        parse: models.map((model) => ({ ...cent(must(parse[0], 'parse')), model })),
        explain: models.map((model) => ({ ...cent(must(explain[0], 'explain')), model })),
        recommended: { parse: null, explain: null },
      };
      const check = options('pnpm eval --impl real --split test --runs 3 --models recommended');
      return planJobs(selectCases(cases, check), check, last).reduce(
        (sum, { usd }) => sum + usd,
        0,
      );
    };
    const [onSonnet, onOpus] = commands.map((command) => {
      const { models, suite } = options(command);
      expect(suite).toBe('all');
      return costAfter(models === 'recommended' ? [] : models);
    });
    expect(onSonnet).toBeGreaterThan(2); // as before any report: the check asks Opus
    expect(onOpus).toBeCloseTo((40 + 8) * 3 * 0.01);
  });

  it('gives what the runner expects a run to cost', () => {
    const on = (flags: string) =>
      ['claude-sonnet-5-5', 'claude-opus-5-5'].map((model) =>
        cost(`pnpm eval --impl real ${flags} --models ${model}`),
      );
    expect(tables(text, 'Run', 'On Sonnet 5.5').map(([, ...costs]) => costs)).toEqual([
      on('--split dev --sample 20 --runs 1'),
      on('--split dev --runs 1'),
      on('--split test --runs 3'),
    ]);
    expect(text).toContain(`comes to ${cost('pnpm eval --impl real')}, so`);
    expect(aiConfig({}).models).toMatchObject({
      ask: 'claude-opus-5-5',
      explain: 'claude-opus-5-5',
    });
  });

  it('shows a case as it is in the files', () => {
    const [shown] = z
      .array(ParseCaseSchema)
      .parse(parseYaml(/```yaml\n([\s\S]*?)```/.exec(text)?.[1] ?? ''));
    expect(shown).toEqual(cases.parse.find(({ id }) => id === shown?.id));
  });
});

describe('docs/runbook.md', () => {
  const text = read('docs/runbook.md');
  const all = (pattern: string) =>
    globSync(pattern, { cwd: ROOT })
      .map((path) => read(path))
      .join('\n');
  const workflows = all('.github/workflows/*.yml');
  const keys = tables(text, 'Key', 'Make a new one in').map(([key]) => code(key));

  it('says what to look at for every failure that a visitor can see', () => {
    const codes = tables(text, 'A visitor sees', 'Code').map(([, cell]) => code(cell));
    const fromModule = AI_ERROR_CODES.map((each) => failureFor(each).error);
    const fromGuards = ['ai_disabled', 'bot_check_failed', 'rate_limited', 'budget_exhausted'];
    // Whoever left sees nothing.
    const seen = [...fromModule, ...fromGuards].filter((each) => each !== 'aborted');
    expect(codes.toSorted()).toEqual([...new Set(seen)].toSorted());
  });

  it('says how to replace every secret of the workflows and of the deployment', () => {
    const inWorkflows = [...workflows.matchAll(/secrets\.([A-Z_]+)/g)].map((match) => match[1]);
    const deployed = /\| Variable \| Where[\s\S]*?\n\n/.exec(read('docs/plan.md'))?.[0] ?? '';
    const secret = /(?:^|_)(?:KEY|SECRET|TOKEN)(?:_|$)/;
    const inDeployment = [...deployed.matchAll(/`([A-Z_]+)`/g)]
      .map((match) => match[1] ?? '')
      .filter((name) => (secret.test(name) || name === 'DATABASE_URL') && !/PUBLIC/.test(name));
    expect(inDeployment.length).toBeGreaterThan(4);
    expect(keys.toSorted()).toEqual([...new Set([...inWorkflows, ...inDeployment])].toSorted());
  });

  it('names variables that something reads, and commands that exist', () => {
    const readers = `${workflows}\n${all('src/{app,data,db,server}/**/*.ts')}`;
    const names = [...text.matchAll(/\b([A-Z]+(?:_[A-Z]+)+)\b/g)].map((match) => match[1] ?? '');
    expect(names.filter((name) => !readers.includes(name))).toEqual([]);
    const { scripts } = JSON.parse(read('package.json')) as { scripts: Record<string, string> };
    const commands = [...text.matchAll(/`pnpm ([a-z:]+)/g)].map((match) => match[1] ?? '');
    const builtIn = ['dlx', 'audit'];
    expect(commands.filter((name) => !(name in scripts) && !builtIn.includes(name))).toEqual([]);
  });

  it('asks the database only for what it has', () => {
    const [, query = ''] = /```sql\n([\s\S]*?)```/.exec(text) ?? [];
    const names = Object.values(getTableColumns(aiRequests)).map((column) => column.name);
    const asked = [...query.matchAll(/\b[a-z]+(?:_[a-z]+)+\b/g)].map(([name]) => name);
    expect(asked).toContain('cost_usd');
    expect(asked.filter((name) => ![...names, 'ai_requests'].includes(name))).toEqual([]);
  });

  it('names the deployment or the variable in every command that needs one', () => {
    const commands = [...text.matchAll(/^vercel .*$/gm)].map(([line]) => line);
    const bare = /^vercel (?:rollback(?! status)|redeploy|promote|env update)(?! <)/;
    expect(commands.length).toBeGreaterThan(4);
    expect(commands.filter((line) => bare.test(line))).toEqual([]);
  });

  it('gives the caps that the app has', () => {
    const { caps } = aiConfig({});
    expect(text).toContain(`(\`AI_BUDGET_DAILY_USD\`, USD ${caps.dayUsd.toFixed(2)})`);
    expect(text).toContain(`(\`AI_BUDGET_MONTHLY_USD\`, USD ${String(caps.monthUsd)})`);
  });
});

describe('docs/launch.md and infra/cloudflare/', () => {
  const text = read('docs/launch.md');
  const terraform = read('infra/cloudflare/lupa.tf');
  const site = /SITE_URL = 'https:\/\/([^']+)'/.exec(read('src/app/[locale]/layout.tsx'))?.[1];

  it('makes the record and the widget for the address that the app gives itself', () => {
    expect(site).toBeDefined();
    expect(terraform).toContain(`name    = "${site ?? ''}"`);
    expect(terraform).toContain(`domains    = ["${site ?? ''}"]`);
    expect(text).toContain(`https://${site ?? ''}`);
  });

  // Proxied, every visitor would share Cloudflare's addresses, and so the limits of one visitor.
  it('keeps the record out of the proxy', () => {
    expect([...terraform.matchAll(/^\s*proxied\s*=\s*(\w+)/gm)].map(([, on]) => on)).toEqual([
      'false',
    ]);
  });

  it('reads the outputs that Terraform gives, and keeps the secret one hidden', () => {
    const outputs = [...terraform.matchAll(/^output "(\w+)" \{([\s\S]*?)^\}/gm)];
    const read = [...text.matchAll(/terraform output -raw (\w+)/g)].map(([, name]) => name);
    expect(read.toSorted()).toEqual(outputs.map(([, name]) => name).toSorted());
    for (const [, name = '', body = ''] of outputs) {
      expect(/sensitive\s*=\s*true/.test(body), name).toBe(name.includes('secret'));
    }
  });

  it('names commands and variables that exist', () => {
    const { scripts } = JSON.parse(read('package.json')) as { scripts: Record<string, string> };
    const commands = [...text.matchAll(/`pnpm ([a-z:]+)/g)].map((match) => match[1] ?? '');
    expect(commands).toContain('examples:record');
    expect(commands.filter((name) => !(name in scripts) && name !== 'dlx')).toEqual([]);
    const known = read('docs/plan.md');
    const names = [...text.matchAll(/\b([A-Z]+(?:_[A-Z]+)+)\b/g)].map((match) => match[1] ?? '');
    expect(names).toContain('TURNSTILE_SECRET_KEY');
    expect(names.filter((name) => !known.includes(`\`${name}\``))).toEqual([]);
  });
});

describe('docs/testing.md', () => {
  const text = read('docs/testing.md');
  const layers = tables(text, 'Layer', 'Command', 'CI job');

  it('has every job of CI, each with a command that it runs', () => {
    const ci = read('.github/workflows/ci.yml');
    const jobs = [
      ...(ci.split(/^jobs:$/m)[1] ?? '').matchAll(
        /^ {2}([\w-]+):\n([\s\S]*?)(?=^ {2}\S|(?![\s\S]))/gm,
      ),
    ];
    expect(new Set(layers.map(([, , job]) => code(job)))).toEqual(
      new Set(jobs.map(([, name]) => name)),
    );
  });

  it('names commands that exist', () => {
    const { scripts } = JSON.parse(read('package.json')) as { scripts: Record<string, string> };
    const commands = [...text.matchAll(/`pnpm ([a-z0-9:]+)/g)].map((match) => match[1] ?? '');
    expect(commands.length).toBeGreaterThan(layers.length);
    expect(commands.filter((name) => !(name in scripts))).toEqual([]);
  });

  it('names the prefixes that the stand-in knows', () => {
    const fake = read('src/ai-contract/fake.ts');
    const inCode = [...fake.matchAll(/'(#[a-z]+)'/g)].map(([, prefix]) => prefix);
    const inText = [...text.matchAll(/`(#[a-z]+)`/g)].map(([, prefix]) => prefix);
    expect(new Set(inText)).toEqual(new Set(inCode));
  });
});

describe('docs/i18n-glossary.md', () => {
  const terms = tables(read('docs/i18n-glossary.md'), 'English', 'Spanish', 'String');
  const messages = { en: read('messages/en.json'), es: read('messages/es.json') };
  const string = (locale: 'en' | 'es', key: string) => {
    let at: unknown = JSON.parse(messages[locale]);
    for (const part of key.split('.')) at = (at as Record<string, unknown> | undefined)?.[part];
    return typeof at === 'string' ? at.toLowerCase() : '';
  };

  it('has terms', () => {
    expect(terms.length).toBeGreaterThanOrEqual(20);
  });

  it.each(terms)('%s / %s is what the string says', (en = '', es = '', cell) => {
    expect(string('en', code(cell))).toContain(en.toLowerCase());
    expect(string('es', code(cell))).toContain(es.toLowerCase());
  });

  it('is followed: no string has a word that it rules out', () => {
    const ruledOut = /per[ií]odo|transacci[oó]n|consumo|importe|\busted|una gráfica|con guion/gi;
    const found = [...messages.es.matchAll(ruledOut)].map(([word]) => word.toLowerCase());
    expect(found.filter((word) => word !== 'periodo')).toEqual([]);
  });
});

describe('links', () => {
  const files = [
    ...readdirSync(ROOT).filter((name) => name.endsWith('.md')),
    ...readdirSync(join(ROOT, 'docs'), { recursive: true, encoding: 'utf8' })
      .filter((name) => name.endsWith('.md'))
      .map((name) => join('docs', name)),
  ];
  const slug = (heading: string) =>
    heading
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s_-]/gu, '')
      .trim()
      .replace(/\s/g, '-');
  const headings = (path: string) =>
    [
      ...read(path)
        .replace(/```[\s\S]*?```/g, '')
        .matchAll(/^#+ (.*)$/gm),
    ].map((m) => slug(m[1] ?? ''));

  it.each(files)('in %s lead to files and headings that exist', (file) => {
    const text = read(file)
      .replace(/```[\s\S]*?```/g, '')
      .replace(/`[^`\n]*`/g, '');
    for (const [, target = ''] of text.matchAll(/\]\(([^)\s]+)\)/g)) {
      if (/^[a-z]+:/.test(target)) continue;
      const [path = '', anchor] = target.split('#');
      const to = path === '' ? file : join(dirname(file), decodeURIComponent(path));
      expect(existsSync(join(ROOT, to)), `${file}: ${target}`).toBe(true);
      if (anchor !== undefined) expect(headings(to), `${file}: ${target}`).toContain(anchor);
    }
  });
});

describe('docs/design/palette-check.md', () => {
  const text = read('docs/design/palette-check.md');
  const css = read('src/styles/tokens.css');
  const themes = { light: css.indexOf(':root {'), dark: css.indexOf(":root[data-theme='dark'] {") };
  const value = (theme: 'light' | 'dark', token: string) =>
    new RegExp(`${token}: (#[0-9a-f]{6});`).exec(css.slice(themes[theme]))?.[1];

  const checked = tables(text, 'Colours', 'Tokens, in order');
  it.each(checked)('%s: the colours checked are the ones in use', (_name, tokens = '') => {
    const names = [...tokens.matchAll(/`(--[a-z0-9-]+)`/g)].map(([, name]) => name ?? '');
    expect(names.length).toBeGreaterThan(1);
    for (const theme of ['light', 'dark'] as const) {
      const colours = names.map((name) => value(theme, name)).join(',');
      const command = text
        .split('\n')
        .filter((line) => line.startsWith(`$ node validate_palette.js "${colours}" `));
      expect(command).toEqual([expect.stringContaining(`--mode ${theme}`)]);
    }
  });

  it('has the output of a run that passed for each', () => {
    expect(checked).toHaveLength(2);
    expect(text.match(/^\$ node validate_palette/gm)).toHaveLength(4);
    expect(text.match(/→ (ALL CHECKS PASS|NO CHECK FAILS)/g)).toHaveLength(4);
    expect(text).not.toContain('[FAIL]');
  });
});

/**
 * CLAUDE.md's architecture map, as `[path, description]` rows. A line that starts with spaces
 * carries on the row above it.
 */
function mapRows(markdown: string): [string, string][] {
  const start = markdown.indexOf('## Architecture map');
  const block = /```\n([\s\S]*?)```/.exec(markdown.slice(start))?.[1] ?? '';
  const rows: [string, string][] = [];
  for (const line of block.split('\n').filter((l) => l.trim() !== '')) {
    const last = rows.at(-1);
    if (line.startsWith(' ') && last) last[1] += ` ${line.trim()}`;
    else {
      const [path = '', ...rest] = line.split(/\s{2,}/);
      rows.push([path, rest.join(' ')]);
    }
  }
  return rows;
}

/** Names the map gives that aren't files or directories of their own. */
const STANDS_FOR: Record<string, string> = {
  // The explorer is the locale's index page.
  'src/app/[locale]/explorer': 'src/app/[locale]/page.tsx',
};

/**
 * What the map names that doesn't exist: each path in the first column, every path-like token,
 * and every item of a list that is one lowercase name (`spec`, `run-query`, `cron/daily`,
 * `en.json`), looked up in the row's directory. A list starts after its label ("pages:"), and
 * text in parentheses isn't checked. Items of more than one word are prose, and so are the
 * ones it calls `later`.
 */
function missingFromMap(markdown: string, exists: (path: string) => boolean): string[] {
  const missing: string[] = [];
  const found = (path: string) =>
    exists(STANDS_FOR[path] ?? path) ||
    ['.ts', '.tsx', '.md', '.json'].some((ext) => exists(`${path}${ext}`));
  for (const [path, description] of mapRows(markdown)) {
    if (!exists(path)) missing.push(path);
    const dir = path.endsWith('/') ? path : `${dirname(path)}/`;
    const plain = description.replace(/\([^)]*\)/g, ' ');
    for (const token of plain.match(/\b(?:src|e2e|test|scripts|docs|data)\/[\w./[\]-]*\w/g) ?? []) {
      if (!found(token)) missing.push(token);
    }
    // A clause is a list, after its label if it has one: "pages: explorer, evals".
    const items = plain
      .split(/;| — /)
      .flatMap((clause) => (clause.split(':').at(-1) ?? '').split(','))
      .map((item) => item.trim());
    for (const item of items) {
      if (!/^[a-z][a-z0-9-]*(?:\/[a-z0-9-]+)*(?:\.[a-z]+|\/)?$/.test(item)) continue;
      const target = `${dir}${item}`.replace(/\/$/, '');
      if (!found(target)) missing.push(`${path} ${item}`);
    }
  }
  return missing;
}

describe("the README's who wrote what", () => {
  const section = /## Who wrote what\n([\s\S]*?)\n## /.exec(read('README.md'))?.[1] ?? '';

  it('points to the authorship job and to the history of src/ai/', () => {
    expect(section).toContain('`ai-handover`');
    expect(section).toContain('(.github/workflows/ci.yml)');
    expect(section).toContain('(scripts/authorship.ts)');
    expect(section).toContain('`git log -- src/ai`');
  });

  it('describes a job that CI runs with the tags it needs', () => {
    const ci = read('.github/workflows/ci.yml');
    const job = /\n {2}authorship:\n([\s\S]*?)(?=\n {2}\S|$)/.exec(ci)?.[1] ?? '';
    expect(job).toContain('run: node scripts/authorship.ts');
    // A shallow clone has no tags, and the job fails without ai-handover.
    expect(job).toContain('fetch-depth: 0');
  });
});

describe("CLAUDE.md's architecture map", () => {
  const onDisk = (path: string) => existsSync(join(ROOT, path));
  const text = read('CLAUDE.md');

  it('reads the map as rows', () => {
    const rows = mapRows(text);
    expect(rows.length).toBeGreaterThanOrEqual(19);
    expect(rows.map(([path]) => path)).toContain('src/core/');
    const core = rows.find(([path]) => path === 'src/core/')?.[1] ?? '';
    expect(core).toContain('encode, pricing, contrast');
  });

  it('names only directories and modules that exist', () => {
    expect(missingFromMap(text, onDisk)).toEqual([]);
  });

  it('names what is missing from a map that has drifted', () => {
    const drifted = [
      '## Architecture map',
      '',
      '```',
      'src/core/              pure TypeScript: spec, dates, gone-module,',
      '                       period (in a paren: not-checked), encode',
      'src/nowhere/           a directory that went away',
      'src/components/        explorer/ (filters), charts/; ask/ later',
      'docs/                  plan; see test/no-such.test.ts',
      '```',
    ].join('\n');
    expect(missingFromMap(drifted, onDisk)).toEqual([
      'src/core/ gone-module',
      'src/nowhere/',
      'test/no-such.test.ts',
    ]);
  });
});
