import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { CATALOGS, DATASET_IDS } from '@/data/catalog';
import { localDate } from '@/data/materialize';

// The daily cron must fire after local midnight in every dataset's time zone, all year, even
// when Vercel Hobby runs it as late as the end of the scheduled hour (ADR 0003).
const config = JSON.parse(readFileSync('vercel.json', 'utf8')) as {
  crons: { path: string; schedule: string }[];
};

describe('vercel.json cron', () => {
  const [cron] = config.crons;

  it('calls /api/cron/daily once a day at a fixed UTC hour', () => {
    expect(config.crons).toHaveLength(1);
    expect(cron?.path).toBe('/api/cron/daily');
    expect(cron?.schedule).toMatch(/^0 \d{1,2} \* \* \*$/);
  });

  it.each(DATASET_IDS.flatMap((id) => ['2026-01-15', '2026-07-15'].map((day) => [id, day])))(
    'fires after local midnight in %s on %s, through the whole hour',
    (datasetId, day) => {
      const hour = Number(cron?.schedule.split(' ')[1]);
      const timeZone = CATALOGS[datasetId as 'us' | 'co'].dataset.timeZone;
      for (const minute of [0, 59]) {
        const at = new Date(
          `${day}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00Z`,
        );
        expect(localDate(timeZone, at)).toBe(day);
      }
    },
  );
});
