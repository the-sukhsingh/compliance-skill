import { validateChange } from '../contracts/validation.mjs';

/** Normalize a JSON integration envelope into the engine's change contract. */
export function normalizeChange(input) {
  const errors = validateChange(input);
  if (errors.length) throw new TypeError(`Invalid change: ${errors.join('; ')}`);
  return {
    schemaVersion: '1.0',
    id: input.id,
    source: input.source,
    repository: input.repository,
    assessedAt: input.assessedAt ?? null,
    evidence: {
      reviewReference: input.evidence?.reviewReference ?? null,
      changeSummaryReference: input.evidence?.changeSummaryReference ?? null
    }
  };
}
