import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { isUtcTimestamp } from '../src/contracts/time.mjs';
import { validateReport } from '../src/contracts/validation.mjs';
import { normalizeChange } from '../src/integration/json-adapter.mjs';
import { runPipeline } from '../src/engine/pipeline.mjs';

const change = { schemaVersion: '1.0', id: 'c1', source: 'ide', repository: 'example/repo',
  evidence: { changeSummaryReference: 'summary-1' } };

test('missing review evidence produces advisory remediation', () => {
  const report = runPipeline(change);
  assert.equal(report.assessment, 'risk_indicators_only');
  assert.equal(report.metadata.evaluatedRules, 2);
  assert.equal(report.metadata.findingsCount, 1);
  assert.equal(report.findings[0].ruleId, 'PROCESS-001');
  assert.deepEqual(report.findings[0].sourceRefs, []);
  assert.equal(report.findings[0].remediation.mode, 'advisory');
  assert.equal('requiresHumanReview' in report.findings[0].remediation, false);
  assert.deepEqual(validateReport(report), []);
});

test('a supplied reference clears the missing-reference indicator', () => {
  assert.deepEqual(runPipeline({ ...change, evidence: { ...change.evidence, reviewReference: 'review-1' } }).findings, []);
});

test('active policies run in stable ID order', () => {
  const report = runPipeline({ ...change, evidence: {} });
  assert.deepEqual(report.findings.map(finding => finding.ruleId), ['PROCESS-001', 'PROCESS-002']);
});

test('invalid envelopes are rejected', () => {
  assert.throws(() => runPipeline({ ...change, source: 'unknown' }), /Invalid change/);
  assert.throws(() => runPipeline({ ...change, evidence: { reviewReference: 3 } }), /reviewReference/);
});

test('rules can be supplied to the orchestrator', () => {
  assert.deepEqual(runPipeline(change, { rules: [] }).findings, []);
});

test('malformed custom rule outputs fail report contract validation', () => {
  const badRule = { id: 'BAD-001', evaluate: () => [{ ruleId: 'BAD-001', severity: 'critical' }] };
  assert.throws(() => runPipeline(change, { rules: [badRule] }), /Invalid report/);
  assert.ok(validateReport({ schemaVersion: '2.0', findings: 'nope' }).length > 0);
});

test('runPipeline supports loading policies from a custom directory', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pipeline-policies-'));
  const policy = JSON.parse(await readFile(new URL('../policies/process-002.json', import.meta.url), 'utf8'));
  try {
    await writeFile(path.join(dir, 'p2.json'), JSON.stringify(policy));
    const report = runPipeline({ ...change, evidence: { reviewReference: 'r1' } }, { policiesDir: dir });
    assert.deepEqual(report.findings.map(f => f.ruleId), ['PROCESS-002']);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('isUtcTimestamp validates leap days and optional milliseconds', () => {
  assert.equal(isUtcTimestamp('2024-02-29T12:00:00Z'), true);
  assert.equal(isUtcTimestamp('2024-02-29T12:00:00.123Z'), true);
  assert.equal(isUtcTimestamp('2025-02-29T12:00:00Z'), false);
  assert.equal(isUtcTimestamp('2026-01-01T00:00:00+00:00'), false);
});

test('normalizeChange normalizes and validates extended provenance fields', () => {
  const normalized = normalizeChange({
    ...change,
    author: 'alice',
    aiAssisted: true,
    riskTier: 'high',
    changedPaths: ['src/cli.mjs'],
    evidence: { ciRunReference: 'ci-1', reviewScope: 'security' }
  });
  assert.equal(normalized.author, 'alice');
  assert.equal(normalized.reviewer, null);
  assert.equal(normalized.aiAssisted, true);
  assert.equal(normalized.riskTier, 'high');
  assert.deepEqual(normalized.changedPaths, ['src/cli.mjs']);
  assert.equal(normalized.evidence.ciRunReference, 'ci-1');
  assert.equal(normalized.evidence.reviewScope, 'security');

  assert.throws(() => normalizeChange({ ...change, aiAssisted: 'yes' }), /aiAssisted/);
  assert.throws(() => normalizeChange({ ...change, riskTier: 'critical' }), /riskTier/);
  assert.throws(() => normalizeChange({ ...change, changedPaths: [''] }), /changedPaths/);
});

test('active waivers suppress matching findings and expired waivers re-trigger', () => {
  const timedChange = { ...change, assessedAt: '2026-06-01T00:00:00Z' };
  const waived = runPipeline(timedChange, {
    waivers: [{ ruleId: 'PROCESS-001', reason: 'Legacy migration', approvedBy: 'sec-lead', expiresAt: '2026-07-01T00:00:00Z' }]
  });
  assert.deepEqual(waived.findings, []);
  assert.equal(waived.metadata.waiversApplied.length, 1);
  assert.equal(waived.metadata.waiversApplied[0].ruleId, 'PROCESS-001');

  const expired = runPipeline(timedChange, {
    waivers: [{ ruleId: 'PROCESS-001', reason: 'Expired', expiresAt: '2026-05-01T00:00:00Z' }]
  });
  assert.equal(expired.findings.length, 1);
  assert.equal(expired.metadata.waiversApplied, undefined);
});
