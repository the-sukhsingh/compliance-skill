import { normalizeChange } from '../integration/json-adapter.mjs';
import { loadRegistry } from '../policies/registry.mjs';

const defaultRules = loadRegistry();

/** Run synchronous, deterministic rules over a normalized change. */
export function runPipeline(input, { rules = defaultRules } = {}) {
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
