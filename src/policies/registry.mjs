import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { loadPolicy, readSourceIds } from './compile.mjs';

/** Load active policies in stable ID order. Duplicate IDs are configuration errors. */
export function loadRegistry(directory = new URL('../../policies/', import.meta.url), { sourceIds } = {}) {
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
  return rules.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}
