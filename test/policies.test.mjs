import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdtemp, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { compilePolicy, loadPolicy } from '../src/policies/compile.mjs';
import { refreshSources } from '../src/sources/refresh.mjs';

const policy = JSON.parse(await readFile(new URL('../policies/process-001.json', import.meta.url), 'utf8'));

test('only supported active policies run', () => {
  assert.throws(() => compilePolicy({ ...policy, status: 'draft' }), /active/);
  assert.throws(() => compilePolicy({ ...policy, check: { field: 'other', operator: 'missing_or_blank' } }), /unsupported/);
  assert.throws(() => compilePolicy({ ...policy, basis: 'legal_mapping' }), /unsupported/);
});

test('loadPolicy validates sourceRefs against the source registry', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'policy-source-'));
  try {
    const validFile = path.join(dir, 'valid.json');
    await writeFile(validFile, JSON.stringify({
      ...policy,
      basis: 'framework_guidance',
      sourceRefs: [{ sourceId: 'nist-ai-rmf', locator: 'Govern 1.1' }]
    }));
    assert.equal(loadPolicy(validFile).id, 'PROCESS-001');

    const unknownFile = path.join(dir, 'unknown.json');
    await writeFile(unknownFile, JSON.stringify({
      ...policy,
      basis: 'legal_mapping',
      sourceRefs: [{ sourceId: 'missing-source', locator: 'Art. 1' }]
    }));
    assert.throws(() => loadPolicy(unknownFile), /Unknown policy source/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('policy compiler supports extended operators and composite checks', () => {
  const baseChange = {
    schemaVersion: '1.0',
    id: 'c-op',
    source: 'pull_request',
    repository: 'example/service',
    assessedAt: null,
    author: 'alice',
    reviewer: 'alice',
    aiAssisted: true,
    riskTier: 'high',
    changedPaths: ['src/auth/token.mjs'],
    evidence: {
      reviewReference: 'rev-1',
      changeSummaryReference: 'sum',
      ciRunReference: 'ci-42',
      reviewScope: 'partial'
    }
  };

  const selfReview = compilePolicy({
    ...policy,
    id: 'REV-001',
    check: {
      allOf: [
        { not: { field: 'reviewer', operator: 'missing_or_blank' } },
        { field: 'reviewer', operator: 'equals', otherField: 'author' }
      ]
    }
  });
  assert.equal(selfReview.evaluate(baseChange).length, 1);
  assert.equal(selfReview.evaluate({ ...baseChange, reviewer: 'bob' }).length, 0);

  const pathAndCi = compilePolicy({
    ...policy,
    id: 'CI-001',
    check: {
      allOf: [
        { field: 'changedPaths', operator: 'matches_regex', value: '^src/auth/' },
        {
          anyOf: [
            { field: 'riskTier', operator: 'in_set', value: ['high'] },
            { field: 'evidence.reviewScope', operator: 'not_equal', value: 'full' }
          ]
        },
        { not: { field: 'evidence.changeSummaryReference', operator: 'min_length', value: 8 } }
      ]
    }
  });
  assert.equal(pathAndCi.evaluate(baseChange).length, 1);
  assert.equal(pathAndCi.evaluate({
    ...baseChange,
    evidence: { ...baseChange.evidence, changeSummaryReference: 'long-summary' }
  }).length, 0);

  assert.throws(() => compilePolicy({ ...policy, check: { field: 'author', operator: 'matches_regex', value: '[' } }), /unsupported/);
  assert.throws(() => compilePolicy({ ...policy, check: { field: 'author', operator: 'min_length', value: 0 } }), /unsupported/);
  assert.throws(() => compilePolicy({ ...policy, check: { field: 'author', operator: 'equals', value: 'a', otherField: 'reviewer' } }), /unsupported/);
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
