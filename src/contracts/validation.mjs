import { isUtcTimestamp } from './time.mjs';

const sources = new Set(['ide', 'cli', 'ci', 'pull_request']);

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
  if (value.evidence !== undefined && (!value.evidence || typeof value.evidence !== 'object' || Array.isArray(value.evidence))) {
    errors.push('evidence must be an object');
  } else {
    for (const key of ['reviewReference', 'changeSummaryReference']) {
      if (value.evidence?.[key] != null && typeof value.evidence[key] !== 'string') {
        errors.push(`${key} must be a string or null`);
      }
    }
  }
  return errors;
}
