import { readFileSync } from 'node:fs';
import { compileApplicability } from './applicability.mjs';

const nonempty = value => typeof value === 'string' && value.trim().length > 0;
const keysMatch = (value, keys) => value && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).every(key => keys.includes(key));
const supportedFields = new Set(['evidence.reviewReference', 'evidence.changeSummaryReference']);

/** Compile the supported declarative policy subset. Unknown checks fail closed at load time. */
export function compilePolicy(policy) {
  const invalid = () => { throw new TypeError('Invalid or unsupported policy'); };
  if (!keysMatch(policy, ['schemaVersion', 'id', 'version', 'status', 'name', 'description', 'basis', 'sourceRefs', 'applicability', 'check', 'finding'])) invalid();
  if (policy.schemaVersion !== '1.0' || !['id', 'version', 'name', 'description'].every(k => nonempty(policy[k]))) invalid();
  if (!['draft', 'active', 'retired'].includes(policy.status)) invalid();
  if (!['internal_example', 'internal_policy', 'framework_guidance', 'legal_mapping'].includes(policy.basis)) invalid();
  if (!Array.isArray(policy.sourceRefs) || !policy.sourceRefs.every(ref =>
    keysMatch(ref, ['sourceId', 'locator']) && nonempty(ref.sourceId) && nonempty(ref.locator))) invalid();
  if (['framework_guidance', 'legal_mapping'].includes(policy.basis) && !policy.sourceRefs.length) invalid();
  if (!keysMatch(policy.check, ['field', 'operator']) || !supportedFields.has(policy.check.field)
      || policy.check.operator !== 'missing_or_blank') invalid();
  const finding = policy.finding;
  if (!keysMatch(finding, ['severity', 'title', 'rationale', 'remediation'])
      || !['low', 'medium', 'high'].includes(finding.severity)
      || !['title', 'rationale', 'remediation'].every(k => nonempty(finding[k]))) invalid();
  if (policy.status !== 'active') throw new TypeError('Only active policies may run');
  const { id, version } = policy;
  const applies = compileApplicability(policy.applicability);
  const field = policy.check.field.split('.')[1];
  const { severity, title, rationale, remediation } = finding;
  return {
    id,
    evaluate(change) {
      if (!applies(change)) return [];
      if (change.evidence[field]?.trim()) return [];
      return [{ ruleId: id, policyVersion: version, severity, title, rationale,
        remediation: { action: remediation, mode: 'advisory' } }];
    }
  };
}

export function readSourceIds(registryUrl = new URL('../../sources/registry.json', import.meta.url)) {
  const registry = JSON.parse(readFileSync(registryUrl, 'utf8'));
  return new Set(registry.map(source => source.id));
}

export function loadPolicy(url, { sourceIds } = {}) {
  const policy = JSON.parse(readFileSync(url, 'utf8'));
  const compiled = compilePolicy(policy);
  const ids = sourceIds ?? readSourceIds();
  if (policy.sourceRefs.some(ref => !ids.has(ref.sourceId))) throw new TypeError('Unknown policy source');
  return compiled;
}
