import { readFileSync } from 'node:fs';
import { compileApplicability } from './applicability.mjs';

const nonempty = value => typeof value === 'string' && value.trim().length > 0;
const keysMatch = (value, keys) => value && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).every(key => keys.includes(key));
const isPrimitive = value => value === null || ['string', 'number', 'boolean'].includes(typeof value);
const supportedFields = new Set([
  'evidence.reviewReference',
  'evidence.changeSummaryReference',
  'evidence.ciRunReference',
  'evidence.reviewScope',
  'author',
  'reviewer',
  'aiAssisted',
  'riskTier',
  'jurisdiction',
  'systemRole',
  'changedPaths',
  'source',
  'repository',
  'product.files',
  'product.dependencies',
  'product.aiDetected',
  'product.telemetryDetected',
  'product.artifacts.readme',
  'product.artifacts.license',
  'product.artifacts.securityPolicy',
  'product.artifacts.privacyPolicy',
  'product.artifacts.modelCard',
  'product.artifacts.ciConfig',
  'product.artifacts.tests',
  'product.artifacts.lockfile',
  'product.signals.hardcodedSecrets',
  'product.signals.insecureHttpUrls',
  'product.signals.dynamicCodeExec',
  'product.signals.committedEnvFiles',
  'product.signals.unpinnedDependencies'
]);

function readField(change, field) {
  return field.split('.').reduce((node, key) => (node == null ? undefined : node[key]), change);
}

function compileCheck(check, invalid) {
  if (!check || typeof check !== 'object' || Array.isArray(check)) invalid();
  if ('allOf' in check) {
    if (!keysMatch(check, ['allOf']) || !Array.isArray(check.allOf) || !check.allOf.length) invalid();
    const predicates = check.allOf.map(sub => compileCheck(sub, invalid));
    return change => predicates.every(fn => fn(change));
  }
  if ('anyOf' in check) {
    if (!keysMatch(check, ['anyOf']) || !Array.isArray(check.anyOf) || !check.anyOf.length) invalid();
    const predicates = check.anyOf.map(sub => compileCheck(sub, invalid));
    return change => predicates.some(fn => fn(change));
  }
  if ('not' in check) {
    if (!keysMatch(check, ['not'])) invalid();
    const predicate = compileCheck(check.not, invalid);
    return change => !predicate(change);
  }
  if (!supportedFields.has(check.field) || typeof check.operator !== 'string') invalid();
  const field = check.field;
  switch (check.operator) {
    case 'missing_or_blank':
      if (!keysMatch(check, ['field', 'operator'])) invalid();
      return change => {
        const val = readField(change, field);
        return val == null || (typeof val === 'string' && !val.trim()) || (Array.isArray(val) && val.length === 0);
      };
    case 'equals':
    case 'not_equal': {
      const hasValue = 'value' in check;
      const hasOther = 'otherField' in check;
      if (hasValue === hasOther) invalid();
      if (hasValue) {
        if (!keysMatch(check, ['field', 'operator', 'value']) || !isPrimitive(check.value)) invalid();
        const expected = check.value;
        return check.operator === 'equals'
          ? change => readField(change, field) === expected
          : change => readField(change, field) !== expected;
      }
      if (!keysMatch(check, ['field', 'operator', 'otherField']) || !supportedFields.has(check.otherField)) invalid();
      const otherField = check.otherField;
      return check.operator === 'equals'
        ? change => readField(change, field) === readField(change, otherField)
        : change => readField(change, field) !== readField(change, otherField);
    }
    case 'in_set': {
      if (!keysMatch(check, ['field', 'operator', 'value']) || !Array.isArray(check.value)
          || !check.value.length || !check.value.every(isPrimitive)) invalid();
      const set = new Set(check.value);
      return change => {
        const val = readField(change, field);
        return Array.isArray(val) ? val.some(item => set.has(item)) : set.has(val);
      };
    }
    case 'matches_regex': {
      if (!keysMatch(check, ['field', 'operator', 'value']) || typeof check.value !== 'string' || !check.value.length) invalid();
      let regex;
      try { regex = new RegExp(check.value); } catch { invalid(); }
      return change => {
        const val = readField(change, field);
        if (typeof val === 'string') return regex.test(val);
        return Array.isArray(val) && val.some(item => typeof item === 'string' && regex.test(item));
      };
    }
    case 'min_length': {
      if (!keysMatch(check, ['field', 'operator', 'value'])
          || !Number.isInteger(check.value) || check.value < 1) invalid();
      const min = check.value;
      return change => {
        const val = readField(change, field);
        if (typeof val === 'string') return val.trim().length >= min;
        return Array.isArray(val) && val.length >= min;
      };
    }
    default:
      invalid();
  }
}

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
  const matches = compileCheck(policy.check, invalid);
  const finding = policy.finding;
  if (!keysMatch(finding, ['severity', 'title', 'rationale', 'remediation'])
      || !['low', 'medium', 'high'].includes(finding.severity)
      || !['title', 'rationale', 'remediation'].every(k => nonempty(finding[k]))) invalid();
  if (policy.status !== 'active') throw new TypeError('Only active policies may run');
  const { id, version } = policy;
  const applies = compileApplicability(policy.applicability);
  const sourceRefs = policy.sourceRefs.map(ref => ({ sourceId: ref.sourceId, locator: ref.locator }));
  const { severity, title, rationale, remediation } = finding;
  return {
    id,
    evaluate(change) {
      if (!applies(change) || !matches(change)) return [];
      return [{ ruleId: id, policyVersion: version, severity, title, rationale, sourceRefs,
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
