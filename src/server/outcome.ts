import { ParseOutcomeSchema } from '@/ai-contract/schemas';
import type { ParseOutcome } from '@/ai-contract/types';
import { validateSpec, type SpecCatalog } from '@/core/validate';

/**
 * An outcome with the right shape whose queries are all valid for the dataset, or null. For what the AI
 * module returns, and for what was stored: the catalog may have changed since.
 */
export function readOutcome(value: unknown, catalog: SpecCatalog): ParseOutcome | null {
  const parsed = ParseOutcomeSchema.safeParse(value);
  if (!parsed.success) return null;
  const { result } = parsed.data;
  const specs =
    result.kind === 'query' ? [result.spec] : result.kind === 'clarify' ? result.options : [];
  return specs.every((spec) => validateSpec(spec, catalog).ok) ? parsed.data : null;
}
