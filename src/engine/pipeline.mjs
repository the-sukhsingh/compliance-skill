import { isUtcTimestamp } from '../contracts/time.mjs';
import { validateReport } from '../contracts/validation.mjs';
import { normalizeChange } from '../integration/json-adapter.mjs';
import { loadPolicyPacks, loadRegistry } from '../policies/registry.mjs';

let defaultRules = null;

function getDefaultRules() {
  defaultRules ??= loadRegistry();
  return defaultRules;
}

function indexActiveWaivers(waivers, referenceTimeIso) {
  if (!Array.isArray(waivers)) throw new TypeError('waivers must be an array');
  const refMs = Date.parse(referenceTimeIso ?? new Date().toISOString());
  const active = new Map();
  for (const waiver of waivers) {
    if (!waiver || typeof waiver !== 'object' || Array.isArray(waiver)) {
      throw new TypeError('Invalid waiver entry');
    }
    if (typeof waiver.ruleId !== 'string' || !waiver.ruleId.trim()
        || typeof waiver.reason !== 'string' || !waiver.reason.trim()) {
      throw new TypeError('Waiver requires non-empty ruleId and reason');
    }
    if (waiver.approvedBy != null && typeof waiver.approvedBy !== 'string') {
      throw new TypeError('Waiver approvedBy must be a string');
    }
    if (waiver.expiresAt != null && !isUtcTimestamp(waiver.expiresAt)) {
      throw new TypeError('Waiver expiresAt must be a UTC timestamp');
    }
    if (waiver.expiresAt && refMs >= Date.parse(waiver.expiresAt)) continue;
    if (!active.has(waiver.ruleId)) {
      active.set(waiver.ruleId, {
        ruleId: waiver.ruleId,
        reason: waiver.reason,
        approvedBy: waiver.approvedBy ?? null,
        expiresAt: waiver.expiresAt ?? null
      });
    }
  }
  return active;
}

/** Run synchronous, deterministic rules over a normalized change. */
export function runPipeline(input, { rules, policiesDir, packs, waivers = [] } = {}) {
  const change = normalizeChange(input);
  const activeRules = rules
    ?? (policiesDir ? loadRegistry(policiesDir) : packs ? loadPolicyPacks(packs) : getDefaultRules());
  const rawFindings = activeRules.flatMap(rule => rule.evaluate(change));
  const activeWaivers = waivers.length ? indexActiveWaivers(waivers, change.assessedAt) : new Map();
  const appliedIds = new Set();
  const findings = [];
  for (const finding of rawFindings) {
    if (activeWaivers.has(finding.ruleId)) {
      appliedIds.add(finding.ruleId);
    } else {
      findings.push(finding);
    }
  }
  const metadata = {
    evaluatedRules: activeRules.length,
    findingsCount: findings.length,
    assessedAt: change.assessedAt,
    ...(appliedIds.size ? { waiversApplied: [...appliedIds].map(id => activeWaivers.get(id)) } : {})
  };
  const report = {
    schemaVersion: '1.0',
    changeId: change.id,
    repository: change.repository,
    assessment: 'risk_indicators_only',
    metadata,
    findings
  };
  const errors = validateReport(report);
  if (errors.length) throw new TypeError(`Invalid report: ${errors.join('; ')}`);
  return report;
}
