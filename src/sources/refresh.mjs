import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../../', import.meta.url));
const digest = bytes => createHash('sha256').update(bytes).digest('hex');

/** Retrieve registered public documents and record changes automatically. */
export async function refreshSources({ registry, directory, fetchDocument = fetch, now = () => new Date() }) {
  const results = [];
  await mkdir(directory, { recursive: true });
  for (const source of registry) {
    try {
      if (!/^[a-z0-9-]+$/.test(source.id) || new URL(source.url).protocol !== 'https:') {
        throw new Error('Invalid source registration');
      }
      const folder = path.join(directory, source.id);
      const statePath = path.join(folder, 'state.json');
      let previous = null;
      try { previous = JSON.parse(await readFile(statePath, 'utf8')); }
      catch (error) { if (error.code !== 'ENOENT') throw error; }
      const response = await fetchDocument(source.url, { signal: AbortSignal.timeout(30000) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const bytes = Buffer.from(await response.arrayBuffer());
      const hash = digest(bytes);
      const changed = previous?.hash !== hash;
      await mkdir(folder, { recursive: true });
      if (changed) await writeFile(path.join(folder, `${hash}.snapshot`), bytes);
      const state = { sourceId: source.id, url: source.url, hash, checkedAt: now().toISOString(),
        changedAt: changed ? now().toISOString() : previous.changedAt,
        lastChangeDetected: changed };
      await writeFile(statePath, JSON.stringify(state, null, 2) + '\n');
      results.push({ id: source.id, changed });
    } catch (error) {
      results.push({ id: source.id, error: error.message });
    }
  }
  return results;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const registry = JSON.parse(await readFile(path.join(root, 'sources/registry.json'), 'utf8'));
    const results = await refreshSources({ registry, directory: path.join(root, '.cache/sources') });
    process.stdout.write(JSON.stringify(results, null, 2) + '\n');
    if (results.some(result => result.error)) process.exitCode = 1;
  } catch (error) {
    process.stderr.write(error.message + '\n');
    process.exitCode = 1;
  }
}
