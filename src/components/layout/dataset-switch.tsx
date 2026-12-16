'use client';

import { useLocale, useTranslations } from 'next-intl';

import { DATASET_IDS, datasetFrom, DATASETS } from '@/data/catalog/datasets';
import { Link } from '@/i18n/navigation';

import { datasetHref } from './link-query';
import { switchLinkClass } from './switch-link';
import { WithQuery } from './with-query';

/** Links that open the explorer with either person's data (plan 4.4, 4.5). */
export function DatasetSwitch() {
  const t = useTranslations('DatasetSwitch');
  const locale = useLocale();

  return (
    <WithQuery>
      {(query) => (
        <ul aria-label={t('label')} className="flex rounded-lg border border-control p-0.5">
          {DATASET_IDS.map((id) => (
            <li key={id} className="flex-auto">
              <Link
                href={datasetHref(id)}
                aria-current={id === datasetFrom(query.get('ds'), locale) ? 'true' : undefined}
                className={`${switchLinkClass} w-full`}
              >
                {locale === 'es' ? DATASETS[id].labelEs : DATASETS[id].labelEn}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </WithQuery>
  );
}
