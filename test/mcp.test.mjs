import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { handleRpcMessage } from '../src/mcp/server.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));

test('MCP handleRpcMessage handles initialize, list_policies, check_change, and errors', async () => {
  const init = await handleRpcMessage({
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: { protocolVersion: '2025-03-26' }
  });
  assert.equal(init.result.protocolVersion, '2025-03-26');
  assert.ok(init.result.capabilities.tools);

  assert.equal(await handleRpcMessage({ jsonrpc: '2.0', method: 'notifications/initialized' }), null);

  const list = await handleRpcMessage({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
  assert.deepEqual(list.result.tools.map(t => t.name), ['check_product', 'check_change', 'list_policies', 'get_source_registry']);

  const policiesRes = await handleRpcMessage({
    jsonrpc: '2.0',
    id: 3,
    method: 'tools/call',
    params: { name: 'list_policies', arguments: {} }
  });
  assert.ok(policiesRes.result.structuredContent.availablePacks.includes('ai-governance'));
  assert.ok(policiesRes.result.structuredContent.availablePacks.includes('product-security'));

  const changeRes = await handleRpcMessage({
    jsonrpc: '2.0',
    id: 4,
    method: 'tools/call',
    params: {
      name: 'check_change',
      arguments: {
        change: { schemaVersion: '1.0', id: 'mcp-1', source: 'ide', repository: 'acme/app' }
      }
    }
  });
  assert.equal(changeRes.result.structuredContent.report.findings.length, 2);

  const sourcesRes = await handleRpcMessage({
    jsonrpc: '2.0',
    id: 5,
    method: 'tools/call',
    params: { name: 'get_source_registry', arguments: {} }
  });
  assert.equal(sourcesRes.result.structuredContent.sources.length, 2);

  const unknownTool = await handleRpcMessage({
    jsonrpc: '2.0',
    id: 6,
    method: 'tools/call',
    params: { name: 'nope', arguments: {} }
  });
  assert.equal(unknownTool.error.code, -32602);
});

test('MCP stdio server responds over newline-delimited JSON-RPC for check_product', async () => {
  const productDir = await mkdtemp(path.join(os.tmpdir(), 'mcp-product-'));
  try {
    await writeFile(path.join(productDir, 'package.json'), JSON.stringify({
      name: 'mcp-demo-app',
      dependencies: { openai: '^4.0.0' }
    }));

    const child = spawn(process.execPath, [path.join(root, 'src/mcp/server.mjs')], { cwd: root });
    const responses = [];
    let buffer = '';

    await new Promise((resolve, reject) => {
      child.on('error', reject);
      child.stdout.setEncoding('utf8');
      child.stdout.on('data', chunk => {
        buffer += chunk;
        let idx = buffer.indexOf('\n');
        while (idx !== -1) {
          const line = buffer.slice(0, idx).trim();
          buffer = buffer.slice(idx + 1);
          if (line) responses.push(JSON.parse(line));
          if (responses.length >= 2) {
            child.kill();
            resolve();
            return;
          }
          idx = buffer.indexOf('\n');
        }
      });

      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05' } })}\n`);
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);
      child.stdin.write(`${JSON.stringify({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'check_product', arguments: { directory: productDir, format: 'markdown' } }
      })}\n`);
    });

    assert.equal(responses[0].result.protocolVersion, '2024-11-05');
    assert.equal(responses[1].result.structuredContent.productSummary.aiDetected, true);
    assert.match(responses[1].result.content[0].text, /AI-001/);
  } finally {
    await rm(productDir, { recursive: true, force: true });
  }
});
