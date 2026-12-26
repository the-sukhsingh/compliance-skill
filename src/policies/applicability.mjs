import { isUtcTimestamp } from '../contracts/time.mjs';

const sources = new Set(['ide', 'cli', 'ci', 'pull_request']);

/** Compile optional source and time constraints into a deterministic predicate. */
export function compileApplicability(scope) {
  if (scope === undefined) return () => true;
  const invalid = () => { throw new TypeError('Invalid policy applicability'); };
  if (!scope || typeof scope !== 'object' || Array.isArray(scope)) invalid();
  const keys = Object.keys(scope);
  if (!keys.length || keys.some(key => !['sources', 'effectiveFrom', 'effectiveUntil'].includes(key))) invalid();
  if (scope.sources !== undefined && (!Array.isArray(scope.sources) || !scope.sources.length
      || new Set(scope.sources).size !== scope.sources.length || scope.sources.some(source => !sources.has(source)))) invalid();
  for (const key of ['effectiveFrom', 'effectiveUntil']) {
    if (scope[key] !== undefined && !isUtcTimestamp(scope[key])) invalid();
  }
  const allowed = scope.sources ? new Set(scope.sources) : null;
  const from = scope.effectiveFrom === undefined ? -Infinity : Date.parse(scope.effectiveFrom);
  const until = scope.effectiveUntil === undefined ? Infinity : Date.parse(scope.effectiveUntil);
  if (from >= until) invalid();
  const timed = Number.isFinite(from) || Number.isFinite(until);
  return change => {
    if (allowed && !allowed.has(change.source)) return false;
    if (!timed) return true;
    if (!isUtcTimestamp(change.assessedAt)) throw new TypeError('assessedAt is required for time-scoped policies');
    const time = Date.parse(change.assessedAt);
    return time >= from && time < until;
  };
}
