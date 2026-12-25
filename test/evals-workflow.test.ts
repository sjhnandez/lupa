import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { z } from 'zod';

import { isModelId, PRICES } from '@/core/pricing';
import { must } from '@/core/must';
import { PARSE_TAGS } from '@/server/eval-report';

import { loadExplainCases, loadParseCases } from '../evals/cases';
import { planJobs, selectCases } from '../scripts/eval-lib';
import { readOptions, type EvalOptions } from '../scripts/eval-options';

/**
 * What .github/workflows/evals.yml starts (plan 9.5). GitHub only says that a flag is wrong once the run is
 * under way, and the real module costs money, so its commands go through the code that reads them here.
 */

const Step = z.object({
  name: z.string().optional(),
  if: z.string().optional(),
  run: z.string().optional(),
  env: z.record(z.string(), z.string()).optional(),
});
const Input = z.object({ options: z.array(z.string()).optional(), default: z.string() });
const text = readFileSync(join(import.meta.dirname, '../.github/workflows/evals.yml'), 'utf8');
const workflow = z
  .object({
    on: z.object({
      schedule: z.array(z.object({ cron: z.string() })),
      pull_request: z.object({ types: z.array(z.string()) }),
      workflow_dispatch: z.object({ inputs: z.record(z.string(), Input) }),
    }),
    permissions: z.record(z.string(), z.string()),
    jobs: z.record(
      z.string(),
      z.object({
        if: z.string(),
        permissions: z.record(z.string(), z.string()).optional(),
        steps: z.array(Step),
      }),
    ),
  })
  .parse(parse(text));

const { inputs } = workflow.on.workflow_dispatch;
const steps = Object.values(workflow.jobs).flatMap((job) => job.steps);
const step = (name: string) =>
  must(
    steps.find((each) => each.name === name),
    name,
  );

/** The options of a step's `pnpm eval`, with its inputs as they are filled in on GitHub. */
function optionsOf(name: string, filled: Record<string, string> = {}, isStub = false): EvalOptions {
  const command = must(step(name).run, name).replace(/"\$(\w+)"/g, (_, variable: string) =>
    must(filled[variable], variable),
  );
  const [pnpm, script, ...args] = command.trim().split(/\s+/);
  expect([pnpm, script]).toEqual(['pnpm', 'eval']);
  return readOptions(args, PARSE_TAGS, () => isStub);
}

/** The inputs as the step's variables: IMPL is `inputs.impl`. */
const variables = (values: Record<string, string>) =>
  Object.fromEntries(
    Object.entries(step('Run by hand').env ?? {}).flatMap(([variable, expression]) => {
      const name = /^\$\{\{ inputs\.(\w+) \}\}$/.exec(expression)?.[1];
      return name === undefined ? [] : [[variable, must(values[name], name)]];
    }),
  );
const byDefault = Object.fromEntries(
  Object.entries(inputs).map(([name, input]) => [name, input.default]),
);

/** The questions of a run before there is a report, on the app's own models. */
const jobsOf = (options: EvalOptions) =>
  planJobs(
    selectCases({ parse: loadParseCases(), explain: loadExplainCases() }, options),
    options,
    null,
  );

describe('the evals workflow', () => {
  it('asks 20 questions of the dev split once when a pull request gets the label', () => {
    const options = optionsOf('Smoke test');
    expect(options).toMatchObject({ impl: 'real', split: 'dev', runs: 1, models: 'recommended' });
    const jobs = jobsOf(options);
    expect(jobs).toHaveLength(20);
    expect(jobs.reduce((sum, { usd }) => sum + usd, 0)).toBeLessThan(options.maxUsd);
    expect(workflow.on.pull_request.types).toEqual(['labeled']);
    expect(workflow.jobs.ask?.if).toContain("github.event.label.name == 'evals'");
  });

  it('holds the test split to the launch gate on the 1st, for USD 2 at most', () => {
    const options = optionsOf('Monthly check');
    expect(options).toMatchObject({
      ...{ impl: 'real', suite: 'all', split: 'test', runs: 3, models: 'recommended' },
      ...{ maxUsd: 2, gate: true, sample: null, tags: [] },
    });
    // Room for any model that costs no more than the launch gate allows.
    const most = { parse: 0.01, explain: 0.005 };
    const usd = jobsOf(options).reduce((sum, { suite }) => sum + most[suite], 0);
    expect(usd).toBeCloseTo(40 * 3 * 0.01 + 8 * 3 * 0.005);
    expect(usd).toBeLessThan(options.maxUsd);
    // And for either model at the guessed token counts, so that the check can start before there is a report.
    for (const model of Object.keys(PRICES).filter(isModelId)) {
      const jobs = jobsOf({ ...options, models: [model] });
      expect(jobs.reduce((sum, job) => sum + job.usd, 0)).toBeLessThan(options.maxUsd);
    }
    expect(workflow.on.schedule).toEqual([
      { cron: expect.stringMatching(/^\d+ \d+ 1 \* \*$/) as string },
    ]);
  });

  it('is a dry run on the fake while the module is the stub', () => {
    for (const name of ['Smoke test', 'Monthly check']) {
      expect(optionsOf(name, {}, true)).toMatchObject({ impl: 'fake', write: true });
    }
    expect(optionsOf('Run by hand', variables(byDefault)).impl).toBe('fake');
  });

  it('takes every choice of its inputs', () => {
    const choices = Object.entries(inputs).flatMap(([name, { options = [] }]) =>
      options.map((option) => ({ ...byDefault, [name]: option })),
    );
    expect(choices.length).toBeGreaterThan(5);
    for (const chosen of choices) {
      expect(optionsOf('Run by hand', variables(chosen))).toMatchObject({
        impl: chosen.impl,
        suite: chosen.suite,
        split: chosen.split,
        write: true,
      });
    }
    const sweep = { ...byDefault, models: 'deepseek-flash,deepseek-v4-pro', max_cost: '10' };
    expect(optionsOf('Run by hand', variables(sweep))).toMatchObject({
      models: sweep.models.split(',').filter(isModelId),
      runs: 3,
      maxUsd: 10,
    });
  });

  // Every label starts a run, if only to skip its job, and a group keeps one waiting run.
  it('has no concurrency group, which would cancel waiting runs', () => {
    expect(text).not.toMatch(/^\s*concurrency:/m);
  });

  it('gives the key only to the steps that ask', () => {
    const withKey = steps.filter((each) => JSON.stringify(each).includes('secrets.'));
    expect(withKey.map(({ name }) => name)).toEqual(['Smoke test', 'Monthly check', 'Run by hand']);
    expect(text.match(/secrets\.\w+/g)).toEqual(
      withKey.map(() => 'secrets.DEEPSEEK_API_KEY_EVALS'),
    );
    for (const { run, env } of withKey) {
      expect(run?.trim()).toMatch(/^pnpm eval [^\n]*$/);
      expect(Object.keys(env ?? {})).toContain('DEEPSEEK_API_KEY');
    }
    expect(workflow.jobs.ask?.if).toContain(
      'github.event.pull_request.head.repo.full_name == github.repository',
    );
  });

  it('puts nothing of an input or a pull request into a script, and writes only from the comment', () => {
    for (const { run } of steps) expect(run ?? '').not.toContain('${{');
    expect(workflow.permissions).toEqual({ contents: 'read' });
    expect(workflow.jobs.ask?.permissions).toBeUndefined();
    const comment = must(workflow.jobs.comment, 'comment');
    expect(comment.permissions).toEqual({ actions: 'read', 'pull-requests': 'write' });
    // Nothing of the branch is there to run.
    expect(comment.steps).toHaveLength(1);
    expect(comment.steps[0]?.run).toMatch(/^gh run download/);
  });
});
