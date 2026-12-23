import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { runnerImport } from 'vite';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AiError } from '@/ai-contract/errors';
import type { AiModule, ParseResult } from '@/ai-contract/types';
import { must } from '@/core/must';
import { EvalReportSchema, type EvalReport } from '@/server/eval-report';

import { loadExplainCases, loadParseCases } from '../evals/cases';
import { usdPerQuestion } from '../evals/estimate';
import { oracleAi } from '../evals/oracle';
import { searchMerchants } from '../test/helpers/merchants';

import {
  commit,
  command,
  lastReport,
  main,
  modelsFor,
  planJobs,
  selectCases,
  writeReport,
  type EvalDeps,
} from './eval-lib';
import type { EvalOptions } from './eval-options';

const cases = { parse: loadParseCases(), explain: loadExplainCases() };
const fake: EvalOptions = {
  impl: 'fake',
  suite: 'all',
  split: 'all',
  models: ['claude-haiku-5-5', 'claude-sonnet-5-5', 'claude-opus-5-5'],
  runs: 1,
  concurrency: 4,
  maxUsd: 3,
  tags: [],
  sample: null,
  write: false,
  gate: false,
};
const real: EvalOptions = { ...fake, impl: 'real', runs: 3, write: true };

const inMemory: EvalDeps['search'] = (work) =>
  work((dataset, query, limit) => Promise.resolve(searchMerchants(dataset, query, limit)));

let folder = '';
let printed: string[] = [];
const print = (text: string) => void printed.push(text);
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'lupa-evals-'));
  printed = [];
});
afterEach(() => {
  rmSync(folder, { recursive: true });
});

const latest = async (from: string) => (await lastReport(from)) ?? undefined;

/** A fake's report, made to pass for a real one with these costs per question. */
async function reported(changed: Partial<EvalReport> = {}): Promise<EvalReport> {
  await main({ ...fake, split: 'test', write: true }, { folder, print });
  const report = must(await latest(folder), 'report');
  for (const file of readdirSync(folder)) rmSync(join(folder, file));
  printed = [];
  return { ...report, ...changed };
}
async function realReport(): Promise<EvalReport> {
  const report = await reported({ impl: 'real', aiVersion: 's3-1' });
  const parse = must(report.parse[0], 'model');
  return {
    ...report,
    parse: [{ ...parse, model: 'claude-haiku-5-5', all: { ...parse.all, meanUsd: 0.5 } }],
    recommended: { parse: { model: 'claude-haiku-5-5', qualifies: true }, explain: null },
  };
}

describe('selectCases', () => {
  const chosen = (options: Partial<EvalOptions>) => selectCases(cases, { ...fake, ...options });

  it('goes by suite and split', () => {
    expect(chosen({})).toEqual(cases);
    expect(chosen({ suite: 'parse' }).explain).toEqual([]);
    expect(chosen({ suite: 'explain' }).parse).toEqual([]);
    const { parse, explain } = chosen({ split: 'test' });
    expect([parse.length, explain.length]).toEqual([40, 8]);
    expect([...parse, ...explain].every(({ split }) => split === 'test')).toBe(true);
  });

  it('goes by tag, which leaves out Explain', () => {
    const { parse, explain } = chosen({ tags: ['safety', 'clarify'] });
    expect(explain).toEqual([]);
    expect(parse.length).toBeGreaterThanOrEqual(18);
    expect(
      parse.every(({ tags }) => tags.some((tag) => tag === 'safety' || tag === 'clarify')),
    ).toBe(true);
  });

  it('samples the same cases each time, of every tag and both suites', () => {
    const { parse, explain } = chosen({ split: 'dev', sample: 20 });
    expect(parse.length + explain.length).toBe(20);
    expect(explain.length).toBeGreaterThanOrEqual(2);
    expect(new Set(parse.map(({ tags }) => tags[0])).size).toBe(10);
    expect(new Set(parse.map(({ locale, dataset }) => `${locale} ${dataset}`)).size).toBe(4);
    expect(chosen({ split: 'dev', sample: 20 })).toEqual({ parse, explain });
    expect(chosen({ sample: 144 })).toEqual(cases);
  });
});

describe('planJobs', () => {
  it('asks each case on each model once before it asks any again', () => {
    const jobs = planJobs(cases, real, null);
    expect(jobs).toHaveLength(144 * 3 * 3);
    const names = jobs.map((job) => `${job.model} ${job.case.id}`);
    expect(new Set(names.slice(0, 144 * 3)).size).toBe(144 * 3);
  });

  it('puts the full sweep at the USD 8 to 10 of plan 9.5', () => {
    const usd = planJobs(cases, real, null).reduce((sum, job) => sum + job.usd, 0);
    expect(usd).toBeGreaterThan(8);
    expect(usd).toBeLessThan(10);
  });

  it('asks the fake each case once, for nothing', () => {
    const jobs = planJobs(cases, fake, null);
    expect(jobs).toHaveLength(144);
    expect(jobs.every(({ usd }) => usd === 0)).toBe(true);
  });
});

describe('what the last report is for', () => {
  it('says what a question costs, if it was a real one with that model', async () => {
    const last = await realReport();
    expect(usdPerQuestion('parse', 'claude-haiku-5-5', last)).toBe(0.5);
    const guess = usdPerQuestion('parse', 'claude-opus-5-5', null);
    expect(guess).toBeGreaterThan(0.001);
    expect(usdPerQuestion('parse', 'claude-opus-5-5', last)).toBe(guess);
    expect(usdPerQuestion('parse', 'claude-haiku-5-5', { ...last, impl: 'fake' })).toBeLessThan(
      0.1,
    );
  });

  it('says which models are recommended, with the defaults of the app until it does', async () => {
    const wanted = { impl: 'real', models: 'recommended' } as const;
    const last = await realReport();
    expect(modelsFor('parse', wanted, last)).toEqual(['claude-haiku-5-5']);
    expect(modelsFor('explain', wanted, last)).toEqual(['claude-opus-5-5']);
    expect(modelsFor('parse', wanted, null)).toEqual(['claude-opus-5-5']);
  });
});

describe('main', () => {
  const load = vi.fn(() => oracleAi(cases.parse));
  beforeEach(() => load.mockClear());

  it('has the oracle right about everything, and leaves no files', async () => {
    expect(await main(fake, { folder, print })).toBe(0);
    expect(printed).toEqual([
      '144 questions to the fake, which costs nothing.',
      '✓ Every answer is right: 120 parse and 24 explain cases.',
    ]);
    expect(readdirSync(folder)).toEqual([]);
  });

  it('refuses to start above the cap, before there is a module to ask', async () => {
    expect(await main(real, { folder, print, load })).toBe(1);
    expect(load).not.toHaveBeenCalled();
    expect(printed[0]).toMatch(
      /^1296 questions to claude-haiku-5-5, .*: about USD 9\.\d\d, going by typical token counts\. The cap is USD 3\.00\.$/,
    );
    expect(printed[1]).toContain('over the cap, so nothing was asked');
    expect(readdirSync(folder)).toEqual([]);
  });

  it('estimates from the last real report when there is one', async () => {
    writeFileSync(join(folder, 'latest.json'), JSON.stringify(await realReport()));
    const options = { ...real, models: 'recommended', suite: 'parse' } as const;
    expect(await main(options, { folder, print, load })).toBe(1);
    expect(printed[0]).toMatch(
      /^360 questions to claude-haiku-5-5: about USD 180\.00, going by the report of 20/,
    );
  });

  it('fails when an answer is wrong, and shows which', async () => {
    const off: ParseResult = { kind: 'unsupported', reason: 'off_topic' };
    const bad = must(cases.parse[0], 'case');
    const ai = oracleAi([bad], () => off);
    const code = await main(
      { ...fake, suite: 'parse' },
      {
        folder,
        print,
        load: () => ({
          ...ai,
          parse: (input, options) =>
            input.question === bad.question
              ? ai.parse(input, options)
              : oracleAi(cases.parse).parse(input, options),
        }),
      },
    );
    expect(code).toBe(1);
    expect(printed[1]).toContain('### Parse failures on fake: 1');
    expect(printed[1]).toContain(bad.id);
  });

  it('fails when a model answered nothing, which says nothing of the model', async () => {
    const dead: AiModule = {
      ...oracleAi([]),
      version: 'dead-key',
      parse: () => Promise.reject(new AiError('upstream', 'invalid x-api-key')),
    };
    const code = await main(
      { ...real, suite: 'parse', sample: 5, models: ['claude-haiku-5-5'], runs: 1 },
      { folder, print, load: () => dead, search: inMemory },
    );
    expect(code).toBe(1);
    expect(printed.at(-1)).toContain('claude-haiku-5-5 answered nothing');
  });

  it('keeps the report of a run whose database would not stop', async () => {
    const stuck: EvalDeps['search'] = async (work) => {
      await inMemory(work);
      throw new Error('the container is gone');
    };
    const run = main(
      { ...real, suite: 'parse', sample: 5, runs: 1 },
      { folder, print, load: () => ({ ...oracleAi(cases.parse), version: 's3-1' }), search: stuck },
    );
    await expect(run).rejects.toThrow('the container is gone');
    expect(await lastReport(folder)).toMatchObject({ impl: 'real', aiVersion: 's3-1' });
  });

  // The monthly check of evals.yml: one model on the test split.
  describe('held to the launch gate', () => {
    const monthly: EvalOptions = {
      ...real,
      split: 'test',
      models: ['claude-haiku-5-5'],
      gate: true,
    };
    const ask = (options: EvalOptions, answer?: Parameters<typeof oracleAi>[1]) =>
      main(options, {
        folder,
        print,
        load: () => ({ ...oracleAi(cases.parse, answer), version: 's3-1' }),
        search: inMemory,
      });

    it('passes a model that is right', async () => {
      expect(await ask(monthly)).toBe(0);
    });

    it('fails one that misses it, and says where', async () => {
      const off: ParseResult = { kind: 'unsupported', reason: 'off_topic' };
      expect(await ask(monthly, () => off)).toBe(1);
      expect(printed.at(-1)).toMatch(/^The launch gate is missed:\n✗ Parse pass rate: \d/);
      // Without the flag, a model that is wrong is a result like any other.
      expect(await ask({ ...monthly, gate: false }, () => off)).toBe(0);
    });

    it('fails a run that is too short to tell', async () => {
      expect(await ask({ ...monthly, runs: 1 })).toBe(1);
      expect(printed.at(-1)).toBe("This run can't tell whether the launch gate holds.");
    });

    it('asks nothing of the fake', async () => {
      expect(await main({ ...fake, gate: true }, { folder, print })).toBe(0);
    });
  });

  it('says so when nothing matches', async () => {
    const options = { ...fake, suite: 'explain', tags: ['safety'] } as const;
    expect(await main({ ...options, tags: ['safety'] }, { folder, print })).toBe(1);
    expect(printed).toEqual(['No case matches those flags.']);
  });
});

describe('commit', () => {
  it('counts changed files, but not the reports of earlier runs', () => {
    const git = (...args: string[]) =>
      execFileSync('git', ['-c', 'user.name=test', '-c', 'user.email=test@example.com', ...args], {
        cwd: folder,
        encoding: 'utf8',
      });
    git('init', '-q');
    git('commit', '-q', '--allow-empty', '--no-verify', '-m', 'first');
    const sha = git('rev-parse', 'HEAD').slice(0, 7);
    mkdirSync(join(folder, 'evals', 'reports'), { recursive: true });
    writeFileSync(join(folder, 'evals', 'reports', 'latest.json'), '{}');
    expect(commit(folder)).toEqual({ sha, dirty: false });
    writeFileSync(join(folder, 'evals', 'runner.ts'), '');
    expect(commit(folder)).toEqual({ sha, dirty: true });
  });
});

describe('lastReport', () => {
  it('is null before the first, and names the file when it is something else', async () => {
    expect(await lastReport(folder)).toBeNull();
    writeFileSync(join(folder, 'latest.json'), '{"v":0}');
    await expect(lastReport(folder)).rejects.toThrow(/latest\.json is no eval report: /);
  });
});

describe('writeReport', () => {
  it('writes the report by date and commit, its summary, and the latest', async () => {
    const report = await reported();
    const name = `${report.createdAt.slice(0, 10)}-${report.sha}`;
    await writeReport(report, folder);
    expect(readdirSync(folder).sort()).toEqual([`${name}.json`, `${name}.md`, 'latest.json']);
    const written = JSON.parse(readFileSync(join(folder, `${name}.json`), 'utf8')) as unknown;
    expect(EvalReportSchema.parse(written)).toEqual(report);
    expect(await lastReport(folder)).toEqual(report);
    expect(readFileSync(join(folder, `${name}.md`), 'utf8')).toMatch(/^## Eval report\n/);

    // Again on the same commit: the first one stays.
    await writeReport({ ...report, aiVersion: 'fake-again' }, folder);
    expect(readdirSync(folder)).toContain(`${name}-2.json`);
    expect(EvalReportSchema.parse(written)).toEqual(report);
    expect((await lastReport(folder))?.aiVersion).toBe('fake-again');
  });

  it('keeps a full comparison as the latest until there is another', async () => {
    const full = comparison(await realReport());
    await writeReport(full, folder);
    for (const lesser of [
      await reportedElsewhere(),
      { ...full, split: 'dev', recommended: { parse: null, explain: null } } as const,
      { ...full, runs: 1 },
      { ...full, complete: false },
      { ...full, parse: full.parse.slice(0, 1) },
    ]) {
      await writeReport({ ...lesser, aiVersion: 'lesser' }, folder);
      expect((await lastReport(folder))?.aiVersion).toBe('s3-1');
    }
    await writeReport({ ...full, aiVersion: 's3-2' }, folder);
    expect((await lastReport(folder))?.aiVersion).toBe('s3-2');
  });

  it('takes any real report over the fake, until there is a full comparison', async () => {
    await writeReport(await reportedElsewhere(), folder);
    const part = { ...(await realReport()), runs: 1, aiVersion: 'part' };
    await writeReport(await reportedElsewhere(), folder);
    await writeReport(part, folder);
    expect((await lastReport(folder))?.aiVersion).toBe('part');
    await writeReport(await reportedElsewhere(), folder);
    expect((await lastReport(folder))?.aiVersion).toBe('part');
  });

  /** The same with a second model, and three runs: what a sweep gives. */
  function comparison(report: EvalReport): EvalReport {
    const and = <T extends { model: string }>(models: T[]) => [
      ...models,
      ...models.map((each) => ({ ...each, model: 'claude-opus-5-5' })),
    ];
    return { ...report, runs: 3, parse: and(report.parse), explain: and(report.explain) };
  }

  /** A fake's report, made in another folder: `reported` empties this one. */
  async function reportedElsewhere(): Promise<EvalReport> {
    const other = mkdtempSync(join(tmpdir(), 'lupa-evals-'));
    try {
      await main({ ...fake, suite: 'explain', write: true }, { folder: other, print });
      return must(await latest(other), 'report');
    } finally {
      rmSync(other, { recursive: true });
    }
  }
});

describe('command', () => {
  it('explains a flag it does not know, and asks nothing', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(await command(['--impl', 'live'])).toBe(1);
    expect(error.mock.calls[0]?.[0]).toMatch(
      /^--impl must be one of fake, real, auto\.\n\npnpm eval /,
    );
    error.mockRestore();
  });

  it('works once Vite has loaded it, as pnpm eval does', async () => {
    const root = join(import.meta.dirname, '..');
    const { module } = await runnerImport<typeof import('./eval-lib.ts')>(
      join(root, 'scripts', 'eval-lib.ts'),
      {
        root,
        configFile: false,
        logLevel: 'error',
        resolve: { alias: { '@': join(root, 'src') } },
      },
    );
    expect(await module.main({ ...fake, sample: 20 }, { folder, print })).toBe(0);
  }, 20_000);
});
