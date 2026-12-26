import { normalizeChange } from './json-adapter.mjs';

function assertObject(payload, name) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new TypeError(`${name} payload must be an object`);
  }
}

/** Normalize a CI pipeline event payload into the engine's change contract. */
export function fromCiRun(payload) {
  assertObject(payload, 'CI');
  const id = payload.id ?? (payload.runId != null ? `ci-${payload.runId}` : undefined);
  const defaultCiRef = payload.runUrl ?? (payload.runId != null ? String(payload.runId) : null);
  return normalizeChange({
    schemaVersion: '1.0',
    id,
    source: 'ci',
    repository: payload.repository ?? payload.repo,
    assessedAt: payload.assessedAt ?? payload.startedAt,
    author: payload.author ?? payload.actor ?? null,
    reviewer: payload.reviewer ?? null,
    aiAssisted: payload.aiAssisted ?? null,
    riskTier: payload.riskTier ?? null,
    jurisdiction: payload.jurisdiction ?? null,
    systemRole: payload.systemRole ?? null,
    changedPaths: payload.changedPaths ?? payload.files,
    evidence: {
      reviewReference: payload.evidence?.reviewReference ?? payload.reviewReference ?? null,
      changeSummaryReference: payload.evidence?.changeSummaryReference ?? payload.changeSummaryReference ?? null,
      ciRunReference: payload.evidence?.ciRunReference ?? payload.ciRunReference ?? defaultCiRef,
      reviewScope: payload.evidence?.reviewScope ?? payload.reviewScope ?? null
    }
  });
}
