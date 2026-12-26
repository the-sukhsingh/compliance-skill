import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { searchSourceControls } from '../src/sources/search.mjs';

test('searchSourceControls queries OSCAL JSON, OWASP ASVS JSON, HTML, PDF, and uncached sources', async () => {
  const cacheDir = await mkdtemp(path.join(os.tmpdir(), 'source-search-'));
  try {
    const missing = await searchSourceControls({ sourceId: 'nist-ssdf', query: 'build', cacheDir });
    assert.equal(missing.cached, false);

    // OSCAL JSON fixture
    await mkdir(path.join(cacheDir, 'nist-ssdf'), { recursive: true });
    await writeFile(path.join(cacheDir, 'nist-ssdf/state.json'), JSON.stringify({ hash: 'h1', checkedAt: '2026-01-01T00:00:00Z' }));
    await writeFile(path.join(cacheDir, 'nist-ssdf/h1.snapshot'), JSON.stringify({
      catalog: {
        groups: [{
          id: 'PW',
          controls: [{ id: 'PW.4', title: 'Reuse Well-Secured Software', parts: [{ prose: 'Verify third-party components and lockfiles.' }] }]
        }]
      }
    }));
    const oscalRes = await searchSourceControls({ sourceId: 'nist-ssdf', query: 'third-party', cacheDir });
    assert.equal(oscalRes.format, 'oscal-json');
    assert.equal(oscalRes.matches[0].id, 'PW.4');

    // OWASP ASVS JSON fixture
    await mkdir(path.join(cacheDir, 'owasp-asvs'), { recursive: true });
    await writeFile(path.join(cacheDir, 'owasp-asvs/state.json'), JSON.stringify({ hash: 'h2', checkedAt: '2026-01-01T00:00:00Z' }));
    await writeFile(path.join(cacheDir, 'owasp-asvs/h2.snapshot'), JSON.stringify({
      Requirements: [{
        Shortcode: 'V14',
        Name: 'Configuration',
        Items: [{ Shortcode: 'V14.2.1', Description: 'Verify all components are up to date.', L1: { Required: true } }]
      }]
    }));
    const asvsRes = await searchSourceControls({ sourceId: 'owasp-asvs', query: 'V14.2.1', cacheDir });
    assert.equal(asvsRes.format, 'owasp-asvs-json');
    assert.match(asvsRes.matches[0].text, /L1/);

    // HTML fixture
    await mkdir(path.join(cacheDir, 'eu-gdpr'), { recursive: true });
    await writeFile(path.join(cacheDir, 'eu-gdpr/state.json'), JSON.stringify({ hash: 'h3', checkedAt: '2026-01-01T00:00:00Z' }));
    await writeFile(path.join(cacheDir, 'eu-gdpr/h3.snapshot'), '<html><body><p>Article 13 requires transparent privacy information for data subjects.</p></body></html>');
    const htmlRes = await searchSourceControls({ sourceId: 'eu-gdpr', query: 'Article 13', cacheDir });
    assert.equal(htmlRes.format, 'html');
    assert.match(htmlRes.matches[0].text, /transparent privacy information/);

    // PDF fixture
    await mkdir(path.join(cacheDir, 'in-dpdp-act'), { recursive: true });
    await writeFile(path.join(cacheDir, 'in-dpdp-act/state.json'), JSON.stringify({ hash: 'h4', checkedAt: '2026-01-01T00:00:00Z' }));
    await writeFile(path.join(cacheDir, 'in-dpdp-act/h4.snapshot'), '%PDF-1.7\n...');
    const pdfRes = await searchSourceControls({ sourceId: 'in-dpdp-act', query: 'consent', cacheDir });
    assert.equal(pdfRes.format, 'pdf');
    assert.deepEqual(pdfRes.matches, []);
  } finally {
    await rm(cacheDir, { recursive: true, force: true });
  }
});
