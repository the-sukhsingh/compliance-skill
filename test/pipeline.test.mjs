import test from 'node:test';
import assert from 'node:assert/strict';
import { runPipeline } from '../src/engine/pipeline.mjs';

const change = { schemaVersion: '1.0', id: 'c1', source: 'ide', repository: 'example/repo',
  evidence: { changeSummaryReference: 'summary-1' } };

test('missing review evidence produces advisory remediation', () => {
  const report = runPipeline(change);
  assert.equal(report.assessment, 'risk_indicators_only');
  assert.equal(report.findings[0].ruleId, 'PROCESS-001');
  assert.equal(report.findings[0].remediation.mode, 'advisory');
  assert.equal('requiresHumanReview' in report.findings[0].remediation, false);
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
