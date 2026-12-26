import test from 'node:test';
import assert from 'node:assert/strict';
import { fromPullRequest } from '../src/integration/pull-request-adapter.mjs';
import { fromCiRun } from '../src/integration/ci-adapter.mjs';
import { fromIdeEvent } from '../src/integration/ide-adapter.mjs';
import { runPipeline } from '../src/engine/pipeline.mjs';

test('fromPullRequest maps PR payloads and runs through the pipeline', () => {
  const change = fromPullRequest({
    number: 108,
    repo: 'acme/service',
    author: 'alice',
    reviewers: ['bob'],
    updatedAt: '2026-06-01T10:00:00Z',
    files: ['src/index.mjs'],
    reviewUrl: 'https://git.example/pr/108#review-1',
    jurisdiction: 'EU',
    systemRole: 'provider'
  });
  assert.equal(change.id, 'pr-108');
  assert.equal(change.source, 'pull_request');
  assert.equal(change.reviewer, 'bob');
  assert.equal(change.jurisdiction, 'EU');
  assert.equal(change.systemRole, 'provider');

  const report = runPipeline(change);
  assert.deepEqual(report.findings.map(f => f.ruleId), ['PROCESS-002']);
});

test('fromCiRun maps CI payloads and populates ciRunReference', () => {
  const change = fromCiRun({
    runId: 9001,
    repository: 'acme/service',
    actor: 'ci-bot',
    startedAt: '2026-06-01T10:05:00Z',
    reviewReference: 'rev-9',
    changeSummaryReference: 'sum-9'
  });
  assert.equal(change.id, 'ci-9001');
  assert.equal(change.source, 'ci');
  assert.equal(change.author, 'ci-bot');
  assert.equal(change.evidence.ciRunReference, '9001');
  assert.deepEqual(runPipeline(change).findings, []);
});

test('fromIdeEvent maps IDE payloads and rejects non-object inputs', () => {
  const change = fromIdeEvent({
    sessionId: 'sess-7',
    workspace: 'acme/service',
    user: 'alice',
    aiAssisted: true,
    editedFiles: ['src/cli.mjs'],
    promptSummaryRef: 'prompt-7'
  });
  assert.equal(change.id, 'ide-sess-7');
  assert.equal(change.source, 'ide');
  assert.equal(change.aiAssisted, true);
  assert.equal(change.evidence.changeSummaryReference, 'prompt-7');

  assert.throws(() => fromPullRequest(null), /Pull request payload/);
  assert.throws(() => fromCiRun([]), /CI payload/);
  assert.throws(() => fromIdeEvent('bad'), /IDE payload/);
});
