import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { refreshSources } from '../src/sources/refresh.mjs';

test('refreshSources sends conditional headers and handles 304 Not Modified', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'refresh-304-'));
  const registry = [{ id: 'eu-ai-act', url: 'https://example.org/act' }];
  const seenHeaders = [];
  try {
    const first = await refreshSources({
      directory,
      registry,
      fetchDocument: async (_url, init) => {
        seenHeaders.push(init.headers);
        return new Response('v1', {
          status: 200,
          headers: { etag: '"v1"', 'last-modified': 'Wed, 01 Jan 2026 00:00:00 GMT' }
        });
      }
    });
    assert.equal(first[0].changed, true);

    const second = await refreshSources({
      directory,
      registry,
      fetchDocument: async (_url, init) => {
        seenHeaders.push(init.headers);
        return { status: 304, ok: false, headers: new Headers() };
      }
    });
    assert.deepEqual(second[0], { id: 'eu-ai-act', changed: false, status: 304 });
    assert.equal(seenHeaders[1]['If-None-Match'], '"v1"');
    assert.equal(seenHeaders[1]['If-Modified-Since'], 'Wed, 01 Jan 2026 00:00:00 GMT');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('refreshSources normalizes HTML noise, summarizes diffs, and prunes old snapshots', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'refresh-prune-'));
  const registry = [{ id: 'nist-ai-rmf', url: 'https://example.org/nist' }];
  try {
    await refreshSources({
      directory,
      registry,
      maxSnapshots: 2,
      fetchDocument: async () => new Response(
        '<html><body><script>nonce=1</script><p>Line 1</p></body></html>',
        { headers: { 'content-type': 'text/html' } }
      )
    });

    const htmlNoiseOnly = await refreshSources({
      directory,
      registry,
      maxSnapshots: 2,
      fetchDocument: async () => new Response(
        '<html><body><!-- build 2 --><script>nonce=2</script>  <p>Line 1</p>  </body></html>',
        { headers: { 'content-type': 'text/html' } }
      )
    });
    assert.equal(htmlNoiseOnly[0].changed, false);

    const v2 = await refreshSources({
      directory,
      registry,
      maxSnapshots: 2,
      fetchDocument: async () => new Response('line 1\nline 2', { headers: { 'content-type': 'text/plain' } })
    });
    assert.equal(v2[0].changed, true);
    assert.equal(v2[0].diff.addedLines, 2);

    await refreshSources({
      directory,
      registry,
      maxSnapshots: 2,
      fetchDocument: async () => new Response('line 1\nline 2\nline 3', { headers: { 'content-type': 'text/plain' } })
    });

    const files = await readdir(path.join(directory, 'nist-ai-rmf'));
    const snapshots = files.filter(name => name.endsWith('.snapshot'));
    assert.equal(snapshots.length, 2);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
