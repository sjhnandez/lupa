import type { DateRange } from '@/core/period';
import type { UsageDay } from '@/server/usage-types';

export const questionsOf = ({ live, cache, recorded }: UsageDay) => live + cache + recorded;

/** The first and the last day, which decide whether dates need their year. */
export const rangeOf = (days: UsageDay[]): DateRange => ({
  from: days[0]?.day ?? '',
  to: days.at(-1)?.day ?? '',
});
