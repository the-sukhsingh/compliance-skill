import { normalizeChange } from '../integration/json-adapter.mjs';
import { loadPolicy } from '../policies/compile.mjs';

const reviewEvidenceRule = loadPolicy(new URL('../../policies/process-001.json', import.meta.url));

/** Run synchronous, deterministic rules over a normalized change. */
export function runPipeline(input, { rules = [reviewEvidenceRule] } = {}) {
  const change = normalizeChange(input);
  const findings = rules.flatMap(rule => rule.evaluate(change));
  return {
    schemaVersion: '1.0',
    changeId: change.id,
    repository: change.repository,
    assessment: 'risk_indicators_only',
    findings
  };
}
