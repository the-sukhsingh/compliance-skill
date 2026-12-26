import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { assessProduct, scanProduct } from '../src/scanner/product-scanner.mjs';

test('scanProduct detects AI dependencies, artifacts, and code/config signals', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'product-risky-'));
  try {
    await mkdir(path.join(dir, 'src'), { recursive: true });
    await writeFile(path.join(dir, 'package.json'), JSON.stringify({
      name: 'acme-ai-app',
      dependencies: { openai: '^4.0.0' }
    }));
    await writeFile(path.join(dir, 'src/app.mjs'), [
      'const endpoint = "http://api.insecure.local/v1";',
      'const token = "AKIA1234567890ABCDEF";',
      'export const run = code => eval(code);'
    ].join('\n'));

    const change = await scanProduct(dir);
    assert.equal(change.repository, 'acme-ai-app');
    assert.equal(change.product.aiDetected, true);
    assert.deepEqual(change.product.signals.hardcodedSecrets, ['src/app.mjs']);
    assert.deepEqual(change.product.signals.insecureHttpUrls, ['src/app.mjs']);
    assert.deepEqual(change.product.signals.dynamicCodeExec, ['src/app.mjs']);
    assert.equal(change.product.artifacts.modelCard, false);

    const { report } = await assessProduct(dir);
    const ids = report.findings.map(f => f.ruleId);
    for (const expected of ['AI-001', 'AI-002', 'AI-003', 'PROCESS-001', 'PROCESS-002', 'SEC-001', 'SEC-002', 'SEC-003', 'SEC-004', 'SEC-005']) {
      assert.ok(ids.includes(expected), `Expected finding ${expected} in ${JSON.stringify(ids)}`);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('assessProduct passes cleanly when required artifacts and evidence are present', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'product-clean-'));
  try {
    await mkdir(path.join(dir, '.github/workflows'), { recursive: true });
    await mkdir(path.join(dir, 'test'), { recursive: true });
    await writeFile(path.join(dir, 'package.json'), JSON.stringify({
      name: 'acme-clean-ai',
      dependencies: { '@anthropic-ai/sdk': '^0.30.0' }
    }));
    await writeFile(path.join(dir, 'package-lock.json'), '{}');
    await writeFile(path.join(dir, 'README.md'), '# Clean AI');
    await writeFile(path.join(dir, 'LICENSE'), 'MIT');
    await writeFile(path.join(dir, 'SECURITY.md'), '# Security');
    await writeFile(path.join(dir, 'PRIVACY.md'), '# Privacy');
    await writeFile(path.join(dir, 'MODEL_CARD.md'), '# Model Card');
    await writeFile(path.join(dir, '.github/workflows/ci.yml'), 'on: [push]');
    await writeFile(path.join(dir, 'test/app.test.mjs'), 'import test from "node:test";');

    const { report } = await assessProduct(dir, {
      evidence: { reviewReference: 'PR-42', changeSummaryReference: 'CHANGELOG.md#42', ciRunReference: 'run-42' }
    });
    assert.deepEqual(report.findings, []);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('assessProduct detects data-privacy signals and honors .compliance.json config and waivers', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'product-privacy-'));
  try {
    await mkdir(path.join(dir, 'vendor'), { recursive: true });
    await writeFile(path.join(dir, 'package.json'), JSON.stringify({
      name: 'telemetry-app',
      dependencies: { 'posthog-js': '^1.0.0' }
    }));
    await writeFile(path.join(dir, '.env'), 'API_KEY=secret');
    await writeFile(path.join(dir, 'vendor/ignored.js'), 'eval("x")');
    await writeFile(path.join(dir, '.compliance.json'), JSON.stringify({
      packs: ['data-privacy', 'product-security'],
      ignorePaths: ['vendor'],
      waivers: [{ ruleId: 'PRIV-003', reason: 'Proprietary internal tool' }]
    }));

    const { change, report } = await assessProduct(dir);
    assert.equal(change.product.telemetryDetected, true);
    assert.deepEqual(change.product.signals.committedEnvFiles, ['.env']);
    assert.deepEqual(change.product.signals.dynamicCodeExec, []);

    const ids = report.findings.map(f => f.ruleId);
    assert.ok(ids.includes('PRIV-001'));
    assert.ok(ids.includes('PRIV-002'));
    assert.equal(ids.includes('PRIV-003'), false);
    assert.equal(report.metadata.waiversApplied[0].ruleId, 'PRIV-003');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('assessProduct activates DPDP and GDPR policies by jurisdiction', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'product-dpdp-'));
  try {
    await writeFile(path.join(dir, 'package.json'), JSON.stringify({ name: 'india-app' }));

    const inReport = await assessProduct(dir, { packs: ['data-privacy'], jurisdiction: 'IN' });
    const inIds = inReport.report.findings.map(f => f.ruleId);
    assert.ok(inIds.includes('DPDP-001'));
    assert.ok(inIds.includes('DPDP-002'));
    assert.equal(inIds.includes('GDPR-001'), false);

    const euReport = await assessProduct(dir, { packs: ['data-privacy'], jurisdiction: 'EU' });
    const euIds = euReport.report.findings.map(f => f.ruleId);
    assert.ok(euIds.includes('GDPR-001'));
    assert.equal(euIds.includes('DPDP-001'), false);

    const caReport = await assessProduct(dir, { packs: ['data-privacy'], jurisdiction: 'US-CA' });
    assert.ok(caReport.report.findings.some(f => f.ruleId === 'CCPA-001'));

    const ukReport = await assessProduct(dir, { packs: ['data-privacy'], jurisdiction: 'UK' });
    assert.ok(ukReport.report.findings.some(f => f.ruleId === 'UK-DPA-001'));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('assessProduct detects unpinned dependencies, missing lockfile, and LLM05 eval risks', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'product-ssdf-llm-'));
  try {
    await mkdir(path.join(dir, 'src'), { recursive: true });
    await writeFile(path.join(dir, 'package.json'), JSON.stringify({
      name: 'ai-supply-chain',
      dependencies: { openai: '*' }
    }));
    await writeFile(path.join(dir, 'src/agent.mjs'), 'export const run = s => eval(s);');

    const { report } = await assessProduct(dir, { packs: ['product-security', 'ai-governance'] });
    const ids = report.findings.map(f => f.ruleId);
    assert.ok(ids.includes('SSDF-001'));
    assert.ok(ids.includes('SSDF-002'));
    assert.ok(ids.includes('LLM-001'));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
