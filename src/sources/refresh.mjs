import { readFile, mkdir, writeFile, unlink } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../../', import.meta.url));
const digest = bytes => createHash('sha256').update(bytes).digest('hex');

/** Normalize HTML content to ignore script/style blocks and whitespace noise. */
export function normalizeSourceContent(bytes, contentType = '') {
  if (!String(contentType).toLowerCase().includes('text/html')) return bytes;
  const cleaned = bytes.toString('utf8')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/>\s+</g, '><')
    .replace(/\s+/g, ' ')
    .trim();
  return Buffer.from(cleaned, 'utf8');
}

function summarizeDiff(previousBytes, currentBytes, previousHash) {
  const prevLines = new Set(previousBytes.toString('utf8').split(/\r?\n/));
  const currLines = new Set(currentBytes.toString('utf8').split(/\r?\n/));
  let addedLines = 0;
  let removedLines = 0;
  for (const line of currLines) if (!prevLines.has(line)) addedLines += 1;
  for (const line of prevLines) if (!currLines.has(line)) removedLines += 1;
  return {
    previousHash,
    previousBytes: previousBytes.length,
    currentBytes: currentBytes.length,
    addedLines,
    removedLines
  };
}

/** Retrieve registered public documents and record changes automatically. */
export async function refreshSources({
  registry,
  directory,
  fetchDocument = fetch,
  now = () => new Date(),
  maxSnapshots = 5,
  normalize = normalizeSourceContent
}) {
  if (!Number.isInteger(maxSnapshots) || maxSnapshots < 1) {
    throw new TypeError('maxSnapshots must be a positive integer');
  }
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

      const headers = {};
      if (previous?.etag) headers['If-None-Match'] = previous.etag;
      if (previous?.lastModified) headers['If-Modified-Since'] = previous.lastModified;

      const response = await fetchDocument(source.url, { signal: AbortSignal.timeout(30000), headers });
      const checkedAt = now().toISOString();
      const responseEtag = response.headers?.get?.('etag') ?? null;
      const responseLastMod = response.headers?.get?.('last-modified') ?? null;

      if (response.status === 304 && previous) {
        const state = {
          ...previous,
          etag: responseEtag ?? previous.etag ?? null,
          lastModified: responseLastMod ?? previous.lastModified ?? null,
          checkedAt,
          lastChangeDetected: false
        };
        await mkdir(folder, { recursive: true });
        await writeFile(statePath, JSON.stringify(state, null, 2) + '\n');
        results.push({ id: source.id, changed: false, status: 304 });
        continue;
      }

      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const bytes = Buffer.from(await response.arrayBuffer());
      const normalized = normalize(bytes, response.headers?.get?.('content-type') ?? '');
      const hash = digest(normalized);
      const changed = previous?.hash !== hash;
      await mkdir(folder, { recursive: true });

      let diff = null;
      if (changed) {
        if (previous?.hash) {
          try {
            const prevBytes = await readFile(path.join(folder, `${previous.hash}.snapshot`));
            diff = summarizeDiff(prevBytes, bytes, previous.hash);
          } catch (error) {
            if (error.code !== 'ENOENT') throw error;
          }
        }
        await writeFile(path.join(folder, `${hash}.snapshot`), bytes);
      }

      const prevSnapshots = Array.isArray(previous?.snapshots)
        ? previous.snapshots
        : (previous?.hash ? [previous.hash] : []);
      const snapshots = changed ? [...prevSnapshots.filter(h => h !== hash), hash] : prevSnapshots;
      while (snapshots.length > maxSnapshots) {
        const expired = snapshots.shift();
        if (expired && expired !== hash) {
          await unlink(path.join(folder, `${expired}.snapshot`)).catch(err => {
            if (err.code !== 'ENOENT') throw err;
          });
        }
      }

      const state = {
        sourceId: source.id,
        url: source.url,
        hash,
        etag: responseEtag,
        lastModified: responseLastMod,
        checkedAt,
        changedAt: changed ? checkedAt : previous.changedAt,
        lastChangeDetected: changed,
        lastDiff: changed ? diff : (previous?.lastDiff ?? null),
        snapshots
      };
      await writeFile(statePath, JSON.stringify(state, null, 2) + '\n');
      results.push({ id: source.id, changed, ...(diff ? { diff } : {}) });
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
