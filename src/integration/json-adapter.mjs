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
    author: input.author ?? null,
    reviewer: input.reviewer ?? null,
    aiAssisted: input.aiAssisted ?? null,
    riskTier: input.riskTier ?? null,
    jurisdiction: input.jurisdiction ?? null,
    systemRole: input.systemRole ?? null,
    changedPaths: input.changedPaths ? [...input.changedPaths] : [],
    evidence: {
      reviewReference: input.evidence?.reviewReference ?? null,
      changeSummaryReference: input.evidence?.changeSummaryReference ?? null,
      ciRunReference: input.evidence?.ciRunReference ?? null,
      reviewScope: input.evidence?.reviewScope ?? null
    }
  };
}
