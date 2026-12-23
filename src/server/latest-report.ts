import committed from '../../evals/reports/latest.json';

import { EvalReportSchema, type EvalReport } from './eval-report';

let stored: EvalReport | undefined;

/** The report that the /evals page shows (plan 9.4): the last one that `pnpm eval` put in latest.json. */
export const latestReport = (): EvalReport => (stored ??= EvalReportSchema.parse(committed));
