import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { access, mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const skillDir = path.join(root, '.agents/skills/compliance-check');
const auditScript = path.join(skillDir, 'scripts/audit.mjs');

const runAudit = (args, { input } = {}) => spawnSync(process.execPath, [auditScript, ...args], {
  cwd: root,
  input,
  encoding: 'utf8'
});

test('compliance-check SKILL.md has valid frontmatter and resolving relative links', async () => {
  const skillText = await readFile(path.join(skillDir, 'SKILL.md'), 'utf8');
  assert.match(skillText, /^---\r?\nname: compliance-check\r?\ndescription:/);
  for (const match of skillText.matchAll(/\]\(\.\/([^)]+)\)/g)) {
    await access(path.join(skillDir, match[1]));
  }
});

test('skill audit script supports scan, list-policies, explain, validate-policy, list-sources, and init-config', async () => {
  assert.equal(runAudit(['--help']).status, 0);

  const list = runAudit(['--list-policies']);
  assert.equal(list.status, 0);
  assert.ok(JSON.parse(list.stdout).availablePacks.includes('data-privacy'));

  const explain = runAudit(['--explain', 'DPDP-001']);
  assert.equal(explain.status, 0);
  assert.equal(JSON.parse(explain.stdout).policy.id, 'DPDP-001');

  const validate = runAudit(['--validate-policy', path.join(root, 'policies/packs/data-privacy/dpdp-001.json')]);
  assert.equal(validate.status, 0);
  assert.equal(JSON.parse(validate.stdout).valid, true);

  const sources = runAudit(['--list-sources']);
  assert.equal(sources.status, 0);
  const sourceList = JSON.parse(sources.stdout);
  assert.equal(sourceList.length, 11);
  assert.ok(sourceList.some(s => s.id === 'in-dpdp-act' && 'cacheState' in s));

  assert.equal(runAudit(['--refresh-sources', '--source', 'missing-source']).status, 1);

  const dir = await mkdtemp(path.join(os.tmpdir(), 'skill-audit-'));
  try {
    await writeFile(path.join(dir, 'package.json'), JSON.stringify({ name: 'skill-demo' }));
    const init = runAudit(['--init-config', dir, '--jurisdiction', 'IN']);
    assert.equal(init.status, 0);
    assert.equal(JSON.parse(init.stdout).config.jurisdiction, 'IN');

    const scan = runAudit(['--scan', dir, '--fail-on', 'high']);
    assert.equal(scan.status, 2);
    assert.ok(JSON.parse(scan.stdout).findings.some(f => f.ruleId === 'DPDP-001'));

    await writeFile(path.join(dir, 'state.json'), '{}');
    const searchMissing = runAudit(['--search-source', 'nist-ssdf', '--cache-dir', dir, '--query', 'PW']);
    assert.equal(searchMissing.status, 0);
    assert.equal(JSON.parse(searchMissing.stdout).cached, false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
