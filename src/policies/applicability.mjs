import { isUtcTimestamp } from '../contracts/time.mjs';

const sources = new Set(['ide', 'cli', 'ci', 'pull_request']);
const systemRoles = new Set(['provider', 'deployer', 'importer', 'distributor', 'internal']);
const allowedKeys = new Set(['sources', 'jurisdictions', 'systemRoles', 'repositories', 'effectiveFrom', 'effectiveUntil']);

const isUniqueNonEmptyStrings = (list, allowed = null) =>
  Array.isArray(list) && list.length > 0 && new Set(list).size === list.length
  && list.every(item => typeof item === 'string' && item.trim().length > 0 && (!allowed || allowed.has(item)));

function compileRepositoryMatcher(patterns) {
  const regexes = patterns.map(pattern => {
    const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
    return new RegExp(`^${escaped}$`);
  });
  return repository => typeof repository === 'string' && regexes.some(rx => rx.test(repository));
}

/** Compile optional source, repository, jurisdiction, role, and time constraints. */
export function compileApplicability(scope) {
  if (scope === undefined) return () => true;
  const invalid = () => { throw new TypeError('Invalid policy applicability'); };
  if (!scope || typeof scope !== 'object' || Array.isArray(scope)) invalid();
  const keys = Object.keys(scope);
  if (!keys.length || keys.some(key => !allowedKeys.has(key))) invalid();
  if (scope.sources !== undefined && !isUniqueNonEmptyStrings(scope.sources, sources)) invalid();
  if (scope.jurisdictions !== undefined && !isUniqueNonEmptyStrings(scope.jurisdictions)) invalid();
  if (scope.systemRoles !== undefined && !isUniqueNonEmptyStrings(scope.systemRoles, systemRoles)) invalid();
  if (scope.repositories !== undefined && !isUniqueNonEmptyStrings(scope.repositories)) invalid();
  for (const key of ['effectiveFrom', 'effectiveUntil']) {
    if (scope[key] !== undefined && !isUtcTimestamp(scope[key])) invalid();
  }
  const allowedSources = scope.sources ? new Set(scope.sources) : null;
  const allowedJurisdictions = scope.jurisdictions ? new Set(scope.jurisdictions) : null;
  const allowedRoles = scope.systemRoles ? new Set(scope.systemRoles) : null;
  const matchesRepo = scope.repositories ? compileRepositoryMatcher(scope.repositories) : null;
  const from = scope.effectiveFrom === undefined ? -Infinity : Date.parse(scope.effectiveFrom);
  const until = scope.effectiveUntil === undefined ? Infinity : Date.parse(scope.effectiveUntil);
  if (from >= until) invalid();
  const timed = Number.isFinite(from) || Number.isFinite(until);
  return change => {
    if (allowedSources && !allowedSources.has(change.source)) return false;
    if (matchesRepo && !matchesRepo(change.repository)) return false;
    if (allowedJurisdictions && !allowedJurisdictions.has(change.jurisdiction)) return false;
    if (allowedRoles && !allowedRoles.has(change.systemRole)) return false;
    if (!timed) return true;
    if (!isUtcTimestamp(change.assessedAt)) throw new TypeError('assessedAt is required for time-scoped policies');
    const time = Date.parse(change.assessedAt);
    return time >= from && time < until;
  };
}
