import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { compilePolicy } from '../src/policies/compile.mjs';
import { refreshSources } from '../src/sources/refresh.mjs';

const policy = JSON.parse(await readFile(new URL('../policies/process-001.json', import.meta.url), 'utf8'));

test('only supported active policies run', () => {
  assert.throws(() => compilePolicy({ ...policy, status: 'draft' }), /active/);
  assert.throws(() => compilePolicy({ ...policy, check: { field: 'other', operator: 'missing_or_blank' } }), /unsupported/);
  assert.throws(() => compilePolicy({ ...policy, basis: 'legal_mapping' }), /unsupported/);
});

test('source refresh detects changes automatically', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'compliance-'));
  try {
    const options = { directory, registry: [{ id: 'example', url: 'https://example.org/' }],
      fetchDocument: async () => new Response('document') };
    const first = await refreshSources(options);
    const second = await refreshSources(options);
    assert.equal(first[0].changed, true);
    assert.equal(second[0].changed, false);
    const updated = await refreshSources({ ...options, fetchDocument: async () => new Response('updated') });
    assert.equal(updated[0].changed, true);
    const failure = await refreshSources({ ...options, fetchDocument: async () => new Response('', { status: 503 }) });
    assert.match(failure[0].error, /503/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
