import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const cliPath = path.join(root, 'src/cli.mjs');
const runCli = (args, { input } = {}) => spawnSync(process.execPath, [cliPath, ...args], {
  cwd: root,
  input,
  encoding: 'utf8'
});

test('cli outputs report JSON for a file path', () => {
  const result = runCli(['examples/change.json']);
  assert.equal(result.status, 0);
  const report = JSON.parse(result.stdout);
  assert.equal(report.changeId, 'change-42');
  assert.deepEqual(report.findings.map(f => f.ruleId), ['PROCESS-001', 'PROCESS-002']);
});

test('cli supports --help', () => {
  const result = runCli(['--help']);
  assert.equal(result.status, 0);
  assert.match(result.stdout, /Usage:/);
});

test('cli reads from stdin with --stdin and -', () => {
  const payload = JSON.stringify({ schemaVersion: '1.0', id: 'c-stdin', source: 'cli', repository: 'example/repo' });
  for (const args of [['--stdin'], ['-']]) {
    const result = runCli(args, { input: payload });
    assert.equal(result.status, 0);
    assert.equal(JSON.parse(result.stdout).changeId, 'c-stdin');
  }
});

test('cli supports --fail-on threshold and --policies directory', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'cli-policies-'));
  const policy = JSON.parse(await readFile(path.join(root, 'policies/process-001.json'), 'utf8'));
  try {
    await writeFile(path.join(dir, 'p1.json'), JSON.stringify(policy));
    const hit = runCli(['--policies', dir, '--fail-on', 'medium', 'examples/change.json']);
    assert.equal(hit.status, 2);
    assert.equal(JSON.parse(hit.stdout).findings.length, 1);

    const below = runCli(['--policies', dir, '--fail-on', 'high', 'examples/change.json']);
    assert.equal(below.status, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('cli exits with status 1 on invalid flags or missing input', () => {
  assert.equal(runCli(['--unknown']).status, 1);
  assert.equal(runCli(['--format', 'xml', 'examples/change.json']).status, 1);
  assert.equal(runCli(['--fail-on', 'critical', 'examples/change.json']).status, 1);
  assert.equal(runCli([]).status, 1);
});

test('cli supports --format sarif and --format markdown', () => {
  const sarifRes = runCli(['--format', 'sarif', 'examples/change.json']);
  assert.equal(sarifRes.status, 0);
  assert.equal(JSON.parse(sarifRes.stdout).version, '2.1.0');

  const mdRes = runCli(['--format=markdown', 'examples/change.json']);
  assert.equal(mdRes.status, 0);
  assert.match(mdRes.stdout, /\| PROCESS-001 \|/);
});

test('cli supports --scan on a product directory with --packs and --fail-on', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'cli-scan-'));
  try {
    await writeFile(path.join(dir, 'package.json'), JSON.stringify({ name: 'scan-demo', dependencies: { openai: '^4.0.0' } }));
    const res = runCli(['--scan', dir, '--packs', 'ai-governance,product-security', '--fail-on', 'high']);
    assert.equal(res.status, 2);
    const report = JSON.parse(res.stdout);
    assert.equal(report.repository, 'scan-demo');
    assert.ok(report.findings.some(f => f.ruleId === 'AI-002'));

    const dpdpRes = runCli(['--scan', dir, '--packs', 'data-privacy', '--jurisdiction', 'IN', '--system-role', 'provider', '--risk-tier', 'high']);
    assert.equal(dpdpRes.status, 0);
    const dpdpReport = JSON.parse(dpdpRes.stdout);
    assert.ok(dpdpReport.findings.some(f => f.ruleId === 'DPDP-001'));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
