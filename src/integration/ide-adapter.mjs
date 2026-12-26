import { normalizeChange } from './json-adapter.mjs';

function assertObject(payload, name) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new TypeError(`${name} payload must be an object`);
  }
}

/** Normalize an IDE or coding-agent event payload into the engine's change contract. */
export function fromIdeEvent(payload) {
  assertObject(payload, 'IDE');
  const id = payload.id ?? (payload.sessionId != null ? `ide-${payload.sessionId}` : undefined);
  return normalizeChange({
    schemaVersion: '1.0',
    id,
    source: 'ide',
    repository: payload.repository ?? payload.workspace,
    assessedAt: payload.assessedAt ?? payload.timestamp,
    author: payload.author ?? payload.user ?? null,
    reviewer: payload.reviewer ?? null,
    aiAssisted: payload.aiAssisted ?? null,
    riskTier: payload.riskTier ?? null,
    jurisdiction: payload.jurisdiction ?? null,
    systemRole: payload.systemRole ?? null,
    changedPaths: payload.changedPaths ?? payload.editedFiles,
    evidence: {
      reviewReference: payload.evidence?.reviewReference ?? payload.reviewReference ?? null,
      changeSummaryReference: payload.evidence?.changeSummaryReference ?? payload.changeSummaryReference ?? payload.promptSummaryRef ?? null,
      ciRunReference: payload.evidence?.ciRunReference ?? payload.ciRunReference ?? null,
      reviewScope: payload.evidence?.reviewScope ?? payload.reviewScope ?? null
    }
  });
}
