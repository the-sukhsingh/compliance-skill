import { isUtcTimestamp } from './time.mjs';

const sources = new Set(['ide', 'cli', 'ci', 'pull_request']);
const severities = new Set(['low', 'medium', 'high']);
const systemRoles = new Set(['provider', 'deployer', 'importer', 'distributor', 'internal']);

export function validateChange(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return ['expected an object'];
  const errors = [];
  for (const key of ['id', 'repository']) {
    if (typeof value[key] !== 'string' || !value[key].trim()) errors.push(`${key} must be a nonempty string`);
  }
  if (value.schemaVersion !== '1.0') errors.push('schemaVersion must be 1.0');
  if (!sources.has(value.source)) errors.push('source must be ide, cli, ci, or pull_request');
  if (value.assessedAt !== undefined && !isUtcTimestamp(value.assessedAt)) {
    errors.push('assessedAt must be a UTC timestamp');
  }
  for (const key of ['author', 'reviewer', 'jurisdiction']) {
    if (value[key] != null && typeof value[key] !== 'string') errors.push(`${key} must be a string or null`);
  }
  if (value.aiAssisted != null && typeof value.aiAssisted !== 'boolean') {
    errors.push('aiAssisted must be a boolean or null');
  }
  if (value.riskTier != null && !severities.has(value.riskTier)) {
    errors.push('riskTier must be low, medium, high, or null');
  }
  if (value.systemRole != null && !systemRoles.has(value.systemRole)) {
    errors.push('systemRole must be provider, deployer, importer, distributor, internal, or null');
  }
  if (value.changedPaths !== undefined) {
    if (!Array.isArray(value.changedPaths)
        || value.changedPaths.some(entry => typeof entry !== 'string' || !entry.trim())) {
      errors.push('changedPaths must be an array of nonempty strings');
    }
  }
  if (value.evidence !== undefined && (!value.evidence || typeof value.evidence !== 'object' || Array.isArray(value.evidence))) {
    errors.push('evidence must be an object');
  } else {
    for (const key of ['reviewReference', 'changeSummaryReference', 'ciRunReference', 'reviewScope']) {
      if (value.evidence?.[key] != null && typeof value.evidence[key] !== 'string') {
        errors.push(`${key} must be a string or null`);
      }
    }
  }
  if (value.product != null) {
    if (typeof value.product !== 'object' || Array.isArray(value.product)) {
      errors.push('product must be an object or null');
    } else {
      for (const key of ['files', 'dependencies']) {
        if (value.product[key] !== undefined && (!Array.isArray(value.product[key])
            || value.product[key].some(entry => typeof entry !== 'string'))) {
          errors.push(`product.${key} must be an array of strings`);
        }
      }
      for (const boolKey of ['aiDetected', 'telemetryDetected']) {
        if (value.product[boolKey] !== undefined && typeof value.product[boolKey] !== 'boolean') {
          errors.push(`product.${boolKey} must be a boolean`);
        }
      }
    }
  }
  return errors;
}

/** Validate a pipeline report against the report contract. */
export function validateReport(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return ['expected an object'];
  const errors = [];
  if (value.schemaVersion !== '1.0') errors.push('schemaVersion must be 1.0');
  for (const key of ['changeId', 'repository']) {
    if (typeof value[key] !== 'string') errors.push(`${key} must be a string`);
  }
  if (value.assessment !== 'risk_indicators_only') errors.push('assessment must be risk_indicators_only');
  if (value.metadata !== undefined) {
    const meta = value.metadata;
    if (!meta || typeof meta !== 'object' || Array.isArray(meta)) {
      errors.push('metadata must be an object');
    } else {
      if (!Number.isInteger(meta.evaluatedRules) || meta.evaluatedRules < 0) {
        errors.push('metadata.evaluatedRules must be a non-negative integer');
      }
      if (!Number.isInteger(meta.findingsCount) || meta.findingsCount < 0) {
        errors.push('metadata.findingsCount must be a non-negative integer');
      }
      if (meta.assessedAt != null && typeof meta.assessedAt !== 'string') {
        errors.push('metadata.assessedAt must be a string or null');
      }
    }
  }
  if (!Array.isArray(value.findings)) {
    errors.push('findings must be an array');
    return errors;
  }
  value.findings.forEach((finding, index) => {
    const prefix = `findings[${index}]`;
    if (!finding || typeof finding !== 'object' || Array.isArray(finding)) {
      errors.push(`${prefix} must be an object`);
      return;
    }
    for (const key of ['ruleId', 'title', 'rationale']) {
      if (typeof finding[key] !== 'string') errors.push(`${prefix}.${key} must be a string`);
    }
    if (finding.policyVersion !== undefined && typeof finding.policyVersion !== 'string') {
      errors.push(`${prefix}.policyVersion must be a string`);
    }
    if (!severities.has(finding.severity)) {
      errors.push(`${prefix}.severity must be low, medium, or high`);
    }
    if (finding.sourceRefs !== undefined) {
      if (!Array.isArray(finding.sourceRefs) || finding.sourceRefs.some(ref =>
        !ref || typeof ref !== 'object' || typeof ref.sourceId !== 'string' || typeof ref.locator !== 'string')) {
        errors.push(`${prefix}.sourceRefs must be an array of sourceId/locator objects`);
      }
    }
    const rem = finding.remediation;
    if (!rem || typeof rem !== 'object' || Array.isArray(rem)) {
      errors.push(`${prefix}.remediation must be an object`);
    } else {
      if (typeof rem.action !== 'string') errors.push(`${prefix}.remediation.action must be a string`);
      if (rem.mode !== 'advisory') errors.push(`${prefix}.remediation.mode must be advisory`);
    }
  });
  return errors;
}
