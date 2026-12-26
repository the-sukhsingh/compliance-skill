import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { loadPolicy, readSourceIds } from './compile.mjs';

const defaultPoliciesDir = fileURLToPath(new URL('../../policies/', import.meta.url));
const byId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

function resolvePackDirs(packs, { baseDir = defaultPoliciesDir, includeCore = true } = {}) {
  const dirs = [];
  if (includeCore && existsSync(baseDir)) dirs.push({ pack: 'core', dir: baseDir });
  for (const pack of packs) {
    if (typeof pack !== 'string' || !/^[a-z0-9-]+$/.test(pack)) {
      throw new TypeError(`Invalid policy pack name: ${pack}`);
    }
    const packDir = path.join(baseDir, 'packs', pack);
    if (!existsSync(packDir)) throw new TypeError(`Unknown policy pack: ${pack}`);
    dirs.push({ pack, dir: packDir });
  }
  return dirs;
}

/** Load active policies in stable ID order. Duplicate IDs are configuration errors. */
export function loadRegistry(directory = defaultPoliciesDir, { sourceIds } = {}) {
  const folder = directory instanceof URL ? fileURLToPath(directory) : directory;
  const ids = new Set();
  const rules = [];
  let cachedSourceIds = sourceIds;
  for (const name of readdirSync(folder).filter(name => name.endsWith('.json')).sort()) {
    const filename = path.join(folder, name);
    const policy = JSON.parse(readFileSync(filename, 'utf8'));
    if (!policy || typeof policy.id !== 'string' || !policy.id.trim()
        || !['draft', 'active', 'retired'].includes(policy.status)) {
      throw new TypeError(`Invalid policy header: ${name}`);
    }
    if (ids.has(policy.id)) throw new TypeError(`Duplicate policy ID: ${policy.id}`);
    ids.add(policy.id);
    if (policy.status === 'active') {
      cachedSourceIds ??= readSourceIds();
      rules.push(loadPolicy(filename, { sourceIds: cachedSourceIds }));
    }
  }
  return rules.sort(byId);
}

/** List available policy pack names under policies/packs/. */
export function listPolicyPacks(baseDir = defaultPoliciesDir) {
  const packsDir = path.join(baseDir, 'packs');
  if (!existsSync(packsDir)) return [];
  return readdirSync(packsDir, { withFileTypes: true })
    .filter(entry => entry.isDirectory())
    .map(entry => entry.name)
    .sort();
}

/** Load active policies from core policies/ and selected named packs in policies/packs/. */
export function loadPolicyPacks(packs = [], options = {}) {
  const sourceIds = readSourceIds();
  const seen = new Set();
  const rules = [];
  for (const { dir } of resolvePackDirs(packs, options)) {
    for (const rule of loadRegistry(dir, { sourceIds })) {
      if (seen.has(rule.id)) throw new TypeError(`Duplicate policy ID across packs: ${rule.id}`);
      seen.add(rule.id);
      rules.push(rule);
    }
  }
  return rules.sort(byId);
}

/** Return policy metadata objects across core and selected packs for inspection tools. */
export function listPolicyMetadata(packs = listPolicyPacks(), options = {}) {
  const entries = [];
  for (const { pack, dir } of resolvePackDirs(packs, options)) {
    for (const name of readdirSync(dir).filter(n => n.endsWith('.json')).sort()) {
      const policy = JSON.parse(readFileSync(path.join(dir, name), 'utf8'));
      entries.push({
        pack,
        id: policy.id,
        version: policy.version,
        status: policy.status,
        name: policy.name,
        description: policy.description,
        basis: policy.basis,
        severity: policy.finding?.severity ?? null,
        applicability: policy.applicability ?? null,
        sourceRefs: policy.sourceRefs ?? []
      });
    }
  }
  return entries.sort(byId);
}

/** Locate the full raw JSON policy document for a rule ID across core and all packs. */
export function getPolicyDocument(ruleId, packs = listPolicyPacks(), options = {}) {
  for (const { pack, dir } of resolvePackDirs(packs, options)) {
    for (const name of readdirSync(dir).filter(n => n.endsWith('.json')).sort()) {
      const policy = JSON.parse(readFileSync(path.join(dir, name), 'utf8'));
      if (policy.id === ruleId) return { pack, policy };
    }
  }
  return null;
}
