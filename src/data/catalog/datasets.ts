import type { Locale } from '../../core/format.ts';

import type { Dataset, DatasetId } from './types.ts';

/**
 * The two datasets on their own, without accounts or merchants, so that components in the browser
 * can name them without loading the catalog.
 */
export const DATASETS: Record<DatasetId, Dataset> = {
  us: {
    id: 'us',
    labelEn: 'Austin · USD',
    labelEs: 'Austin · USD',
    currency: 'USD',
    region: 'US',
    timeZone: 'America/Chicago',
    weekStart: 'sun',
  },
  co: {
    id: 'co',
    labelEn: 'Barranquilla · COP',
    labelEs: 'Barranquilla · COP',
    currency: 'COP',
    region: 'CO',
    timeZone: 'America/Bogota',
    weekStart: 'mon',
  },
};

export const DATASET_IDS: DatasetId[] = ['us', 'co'];

/** Plan 4.4: English opens Austin and Spanish opens Barranquilla. */
export const DEFAULT_DATASET: Record<Locale, DatasetId> = { en: 'us', es: 'co' };

/** The dataset a `ds` parameter names; anything else means the language's default (plan 7.11). */
export function datasetFrom(param: string | null | undefined, locale: Locale): DatasetId {
  return DATASET_IDS.find((id) => id === param) ?? DEFAULT_DATASET[locale];
}
