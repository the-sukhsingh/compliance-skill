import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { loadRegistry } from '../src/policies/registry.mjs';

test('registry skips inactive policies and rejects duplicate IDs', async () => {
  const folder = await mkdtemp(path.join(os.tmpdir(), 'policy-registry-'));
  const policy = JSON.parse(await readFile(new URL('../policies/process-001.json', import.meta.url), 'utf8'));
  try {
    await writeFile(path.join(folder, 'one.json'), JSON.stringify(policy));
    await writeFile(path.join(folder, 'two.json'), JSON.stringify({ ...policy, id: 'DRAFT-001', status: 'draft' }));
    assert.deepEqual(loadRegistry(folder).map(rule => rule.id), ['PROCESS-001']);
    await writeFile(path.join(folder, 'two.json'), JSON.stringify(policy));
    assert.throws(() => loadRegistry(folder), /Duplicate policy ID/);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});
