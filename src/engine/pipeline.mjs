import { validateReport } from '../contracts/validation.mjs';
import { normalizeChange } from '../integration/json-adapter.mjs';
import { loadPolicyPacks, loadRegistry } from '../policies/registry.mjs';

let defaultRules = null;

function getDefaultRules() {
  defaultRules ??= loadRegistry();
  return defaultRules;
}

/** Run synchronous, deterministic rules over a normalized change. */
export function runPipeline(input, { rules, policiesDir, packs } = {}) {
  const change = normalizeChange(input);
  const activeRules = rules
    ?? (policiesDir ? loadRegistry(policiesDir) : packs ? loadPolicyPacks(packs) : getDefaultRules());
  const findings = activeRules.flatMap(rule => rule.evaluate(change));
  const report = {
    schemaVersion: '1.0',
    changeId: change.id,
    repository: change.repository,
    assessment: 'risk_indicators_only',
    metadata: {
      evaluatedRules: activeRules.length,
      findingsCount: findings.length,
      assessedAt: change.assessedAt
    },
    findings
  };
  const errors = validateReport(report);
  if (errors.length) throw new TypeError(`Invalid report: ${errors.join('; ')}`);
  return report;
}
