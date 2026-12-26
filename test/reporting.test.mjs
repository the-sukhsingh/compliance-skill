import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { compilePolicy } from '../src/policies/compile.mjs';
import { runPipeline } from '../src/engine/pipeline.mjs';
import { formatReport } from '../src/reporting/formatters.mjs';

const policy = JSON.parse(await readFile(new URL('../policies/process-001.json', import.meta.url), 'utf8'));
const change = { schemaVersion: '1.0', id: 'c-fmt', source: 'pull_request', repository: 'example/repo' };

test('formatReport produces valid SARIF 2.1.0 output with sourceRefs traceability', () => {
  const tracedRule = compilePolicy({
    ...policy,
    basis: 'framework_guidance',
    sourceRefs: [{ sourceId: 'nist-ai-rmf', locator: 'Govern 1.1' }]
  });
  const report = runPipeline(change, { rules: [tracedRule] });
  const sarif = JSON.parse(formatReport(report, 'sarif'));
  assert.equal(sarif.version, '2.1.0');
  assert.equal(sarif.runs[0].tool.driver.rules[0].id, 'PROCESS-001');
  assert.equal(sarif.runs[0].results[0].level, 'warning');
  assert.deepEqual(sarif.runs[0].results[0].properties.sourceRefs, [{ sourceId: 'nist-ai-rmf', locator: 'Govern 1.1' }]);
});

test('formatReport produces Markdown summary for populated and clean reports', () => {
  const populated = runPipeline(change);
  const md = formatReport(populated, 'markdown');
  assert.match(md, /Compliance Risk Report/);
  assert.match(md, /\| PROCESS-001 \| medium \|/);

  const clean = runPipeline({ ...change, evidence: { reviewReference: 'r1', changeSummaryReference: 's1' } });
  const cleanMd = formatReport(clean, 'markdown');
  assert.match(cleanMd, /No risk indicators detected\./);
  assert.throws(() => formatReport(clean, 'xml'), /Unsupported report format/);
});
