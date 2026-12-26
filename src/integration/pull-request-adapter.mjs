import { normalizeChange } from './json-adapter.mjs';

function assertObject(payload, name) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new TypeError(`${name} payload must be an object`);
  }
}

/** Normalize a pull request event payload into the engine's change contract. */
export function fromPullRequest(payload) {
  assertObject(payload, 'Pull request');
  const id = payload.id ?? (payload.number != null ? `pr-${payload.number}` : undefined);
  return normalizeChange({
    schemaVersion: '1.0',
    id,
    source: 'pull_request',
    repository: payload.repository ?? payload.repo,
    assessedAt: payload.assessedAt ?? payload.updatedAt ?? payload.createdAt,
    author: payload.author ?? payload.user ?? null,
    reviewer: payload.reviewer ?? payload.reviewers?.[0] ?? null,
    aiAssisted: payload.aiAssisted ?? null,
    riskTier: payload.riskTier ?? null,
    jurisdiction: payload.jurisdiction ?? null,
    systemRole: payload.systemRole ?? null,
    changedPaths: payload.changedPaths ?? payload.files,
    evidence: {
      reviewReference: payload.evidence?.reviewReference ?? payload.reviewReference ?? payload.reviewUrl ?? null,
      changeSummaryReference: payload.evidence?.changeSummaryReference ?? payload.changeSummaryReference ?? payload.summaryRef ?? null,
      ciRunReference: payload.evidence?.ciRunReference ?? payload.ciRunReference ?? payload.checkRunUrl ?? null,
      reviewScope: payload.evidence?.reviewScope ?? payload.reviewScope ?? null
    }
  });
}
