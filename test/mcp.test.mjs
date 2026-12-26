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
  assert.deepEqual(list.result.tools.map(t => t.name), [
    'check_product', 'check_change', 'list_policies', 'get_source_registry', 'validate_policy', 'explain_policy', 'search_source_controls'
  ]);

  const resources = await handleRpcMessage({ jsonrpc: '2.0', id: 21, method: 'resources/list' });
  assert.equal(resources.result.resources.length, 4);
  const policySchemaRes = await handleRpcMessage({
    jsonrpc: '2.0',
    id: 22,
    method: 'resources/read',
    params: { uri: 'compliance://schemas/policy' }
  });
  assert.equal(JSON.parse(policySchemaRes.result.contents[0].text).title, 'Compliance policy rule');

  const explain = await handleRpcMessage({
    jsonrpc: '2.0',
    id: 23,
    method: 'tools/call',
    params: { name: 'explain_policy', arguments: { ruleId: 'AI-002' } }
  });
  assert.equal(explain.result.structuredContent.pack, 'ai-governance');
  assert.equal(explain.result.structuredContent.resolvedSources[0].source.id, 'eu-ai-act');

  const validPolicy = await handleRpcMessage({
    jsonrpc: '2.0',
    id: 24,
    method: 'tools/call',
    params: {
      name: 'validate_policy',
      arguments: {
        policy: {
          schemaVersion: '1.0',
          id: 'CUSTOM-1',
          version: '1.0.0',
          status: 'active',
          name: 'Custom check',
          description: 'Check license',
          basis: 'internal_policy',
          sourceRefs: [],
          check: { field: 'product.artifacts.license', operator: 'equals', value: false },
          finding: { severity: 'low', title: 'No license', rationale: 'Missing license', remediation: 'Add LICENSE' }
        }
      }
    }
  });
  assert.equal(validPolicy.result.structuredContent.valid, true);

  const badPolicy = await handleRpcMessage({
    jsonrpc: '2.0',
    id: 25,
    method: 'tools/call',
    params: { name: 'validate_policy', arguments: { policy: { id: 'BAD' } } }
  });
  assert.equal(badPolicy.result.structuredContent.valid, false);

  const searchRes = await handleRpcMessage({
    jsonrpc: '2.0',
    id: 26,
    method: 'tools/call',
    params: { name: 'search_source_controls', arguments: { sourceId: 'nist-ssdf', query: 'software', limit: 3 } }
  });
  assert.equal(searchRes.result.structuredContent.sourceId, 'nist-ssdf');
  assert.equal(typeof searchRes.result.structuredContent.cached, 'boolean');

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
  assert.equal(sourcesRes.result.structuredContent.sources.length, 11);
  assert.ok(sourcesRes.result.structuredContent.sources.some(s => s.id === 'in-dpdp-act'));
  assert.ok(sourcesRes.result.structuredContent.sources.some(s => s.id === 'in-dpdp-rules'));
  assert.ok(sourcesRes.result.structuredContent.sources.some(s => s.id === 'eu-gdpr'));
  assert.ok(sourcesRes.result.structuredContent.sources.some(s => s.id === 'owasp-asvs'));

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
