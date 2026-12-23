import { z } from 'zod';

const ReportSchema = z.object({
  files: z.record(
    z.string(),
    z.object({
      mutants: z.array(
        z.object({
          status: z.string(),
          statusReason: z.string().optional(),
          location: z.object({ start: z.object({ line: z.number() }) }),
        }),
      ),
    }),
  ),
});

/** What a test file says when its set-up failed: `startPostgres` and Vitest's own time limit for hooks. */
const SET_UP_FAILED = /Postgres did not start|Hook timed out/;

/**
 * The mutants that Stryker counts as caught only because a test's set-up failed, as `file:line`. No test
 * has judged them, so the score of a report that has any says too much.
 */
export function caughtByNoTest(report: unknown): string[] {
  return Object.entries(ReportSchema.parse(report).files).flatMap(([file, { mutants }]) =>
    mutants
      .filter(
        ({ status, statusReason = '' }) => status === 'Killed' && SET_UP_FAILED.test(statusReason),
      )
      .map(({ location }) => `${file}:${String(location.start.line)}`),
  );
}
