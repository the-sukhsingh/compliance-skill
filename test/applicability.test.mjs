import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { compilePolicy } from '../src/policies/compile.mjs';
import { runPipeline } from '../src/engine/pipeline.mjs';

const policy = JSON.parse(await readFile(new URL('../policies/process-001.json', import.meta.url), 'utf8'));
const change = { schemaVersion: '1.0', id: 'c1', repository: 'example/repo', source: 'ci' };
const scope = { sources: ['ci'], effectiveFrom: '2026-01-01T00:00:00Z', effectiveUntil: '2027-01-01T00:00:00Z' };
const rules = [compilePolicy({ ...policy, applicability: scope })];
const findings = overrides => runPipeline({ ...change, ...overrides }, { rules }).findings;

test('scope uses source and inclusive start, exclusive end', () => {
  assert.equal(findings({ assessedAt: '2025-12-31T23:59:59Z' }).length, 0);
  assert.equal(findings({ assessedAt: scope.effectiveFrom }).length, 1);
  assert.equal(findings({ assessedAt: scope.effectiveUntil }).length, 0);
  assert.equal(findings({ source: 'ide' }).length, 0);
});

test('time-scoped rules require a valid assessment timestamp', () => {
  assert.throws(() => findings({}), /assessedAt is required/);
  assert.throws(() => findings({ assessedAt: '2026-02-30T00:00:00Z' }), /assessedAt/);
});

test('invalid scope definitions are rejected', () => {
  for (const applicability of [{}, { sources: ['ci', 'ci'] }, { sources: ['unknown'] },
    { systemRoles: ['admin'] }, { jurisdictions: [''] }, { repositories: [] },
    { effectiveFrom: scope.effectiveUntil, effectiveUntil: scope.effectiveFrom }]) {
    assert.throws(() => compilePolicy({ ...policy, applicability }), /applicability/);
  }
});

test('jurisdictions, systemRoles, and repositories filter applicability', () => {
  const scoped = [compilePolicy({
    ...policy,
    applicability: {
      jurisdictions: ['EU', 'UK'],
      systemRoles: ['provider', 'deployer'],
      repositories: ['example/*', 'acme/core']
    }
  })];
  const base = { ...change, jurisdiction: 'EU', systemRole: 'provider', repository: 'example/api' };
  assert.equal(runPipeline(base, { rules: scoped }).findings.length, 1);
  assert.equal(runPipeline({ ...base, repository: 'acme/core' }, { rules: scoped }).findings.length, 1);
  assert.equal(runPipeline({ ...base, jurisdiction: 'US' }, { rules: scoped }).findings.length, 0);
  assert.equal(runPipeline({ ...base, systemRole: 'internal' }, { rules: scoped }).findings.length, 0);
  assert.equal(runPipeline({ ...base, repository: 'other/api' }, { rules: scoped }).findings.length, 0);
});
