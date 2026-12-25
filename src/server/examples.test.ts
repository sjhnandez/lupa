import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { DATASET_IDS, specCatalog } from '@/data/catalog';
import { examples } from '@/data/examples';
import { routing } from '@/i18n/routing';

import committed from '../../data/examples/recordings.json';

import { recordedAnswer, RecordingSchema, type Recording } from './examples';
import { readOutcome } from './outcome';

const DAY = '2026-12-17';
/** All 48, as if a module had answered each as expected. */
const recordings: Recording[] = DATASET_IDS.flatMap((datasetId) =>
  routing.locales.flatMap((locale) =>
    examples(datasetId, locale, DAY).map(({ id, question, spec }) => ({
      id,
      datasetId,
      locale,
      question,
      expected: spec,
      recordedOn: DAY,
      model: 'deepseek-flash',
      aiVersion: '1',
      outcome: {
        result: { kind: 'query', spec },
        trace: { calls: [], toolCalls: [], repairs: 0 },
      },
    })),
  ),
);
const MOST = { question: 'Where do I spend the most?', datasetId: 'us', locale: 'en' } as const;
const ask = (question: string, more: Partial<Parameters<typeof recordedAnswer>[0]> = {}) =>
  recordedAnswer({ ...MOST, today: DAY, question, ...more }, recordings);

describe('recordedAnswer', () => {
  it('finds every example, in its dataset and language', () => {
    expect(recordings).toHaveLength(48);
    for (const recording of recordings) {
      const { question, datasetId, locale } = recording;
      expect(ask(question, { datasetId, locale })).toBe(recording);
    }
  });

  it('reads the question as people type it', () => {
    const found = ask('  where do i spend the MOST');
    expect(found).toMatchObject({ id: 'where-most', datasetId: 'us', locale: 'en' });
  });

  it('has none for another question, language or dataset', () => {
    expect(ask('Where do I spend the least?')).toBeNull();
    expect(ask('¿Dónde gasto más?')).toBeNull();
    expect(ask('Average purchase at Costco')).not.toBeNull();
    expect(ask('Average purchase at Costco', { datasetId: 'co' })).toBeNull();
  });

  it('goes by the id and the language of the recording, not by its question alone', () => {
    const right = ask(MOST.question);
    if (!right) throw new Error('not recorded');
    const from = (change: Partial<Recording>) =>
      recordedAnswer({ ...MOST, today: DAY }, [{ ...right, ...change }]);
    expect(from({})).not.toBeNull();
    expect(from({ id: 'compare-groceries' })).toBeNull();
    expect(from({ locale: 'es' })).toBeNull();
  });

  it('has none for an example that was not recorded', () => {
    expect(recordedAnswer({ ...MOST, today: DAY }, [])).toBeNull();
  });

  it('gives up "since August" when the next August begins, and only that one', () => {
    const rides = 'Uber rides over $20 since August';
    expect(ask(rides, { today: '2027-07-31' })).not.toBeNull();
    expect(ask(rides, { today: '2027-08-01' })).toBeNull();
    expect(ask(MOST.question, { today: '2027-08-01' })).not.toBeNull();
  });

  it('gives up a recording whose example has changed, or that names what is gone', () => {
    const asked = { ...MOST, question: 'Average purchase at Costco', today: DAY };
    const recording = ask(asked.question);
    if (!recording) throw new Error('not recorded');
    const changed = (change: Partial<Recording>) =>
      recordedAnswer(asked, [{ ...recording, ...change }]);
    expect(changed({})).not.toBeNull();
    expect(changed({ question: 'Average purchase at Target' })).toBeNull();
    expect(changed({ expected: { ...recording.expected, filters: {} } })).toBeNull();
    const spec = { ...recording.expected, filters: { merchants: { include: ['us_gone'] } } };
    const { trace } = recording.outcome;
    expect(changed({ outcome: { result: { kind: 'query', spec }, trace } })).toBeNull();
  });
});

describe('data/examples/recordings.json', () => {
  const stored = z.array(RecordingSchema).parse(committed);

  it('holds at most one right answer for each example, from a real model', () => {
    const names = stored.map(({ datasetId, locale, id }) => `${datasetId} ${locale} ${id}`);
    expect(new Set(names).size).toBe(names.length);
    for (const { datasetId, locale, question, recordedOn, outcome, model } of stored) {
      const asked = examples(datasetId, locale, recordedOn).map((example) => example.question);
      expect(asked).toContain(question);
      expect(readOutcome(outcome, specCatalog(datasetId))?.result.kind).toBe('query');
      expect(model).toMatch(/^deepseek-/);
    }
  });

  it('is what the app answers from', () => {
    const [first] = stored;
    if (!first) expect(recordedAnswer({ ...MOST, today: DAY })).toBeNull();
    else expect(recordedAnswer({ ...first, today: first.recordedOn })).toEqual(first);
  });
});
