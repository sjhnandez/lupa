'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';

import { DATASET_IDS, datasetFrom, DATASETS } from '@/data/catalog/datasets';
import { Link } from '@/i18n/navigation';

import { datasetHref } from './link-query';
import { switchLinkClass } from './switch-link';

/** Links that open the explorer with either person's data (plan 4.4, 4.5). */
export function DatasetSwitch() {
  const t = useTranslations('DatasetSwitch');
  const locale = useLocale();
  const query = useSearchParams();
  const current = datasetFrom(query.get('ds'), locale);

  return (
    <ul aria-label={t('label')} className="flex rounded-lg border border-control p-0.5">
      {DATASET_IDS.map((id) => (
        <li key={id} className="flex-auto">
          <Link
            href={datasetHref(id, query, current)}
            aria-current={id === current ? 'true' : undefined}
            className={`${switchLinkClass} w-full`}
          >
            {locale === 'es' ? DATASETS[id].labelEs : DATASETS[id].labelEn}
          </Link>
        </li>
      ))}
    </ul>
  );
}
