#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { runPipeline } from '../engine/pipeline.mjs';
import { compilePolicy, readSourceIds } from '../policies/compile.mjs';
import { getPolicyDocument, listPolicyMetadata, listPolicyPacks } from '../policies/registry.mjs';
import { formatReport } from '../reporting/formatters.mjs';
import { assessProduct } from '../scanner/product-scanner.mjs';
import { searchSourceControls } from '../sources/search.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const supportedProtocolVersions = ['2025-03-26', '2024-11-05'];

const resourceDefinitions = [
  { uri: 'compliance://schemas/change', name: 'Change Schema', file: 'schemas/change.schema.json' },
  { uri: 'compliance://schemas/policy', name: 'Policy Schema', file: 'schemas/policy.schema.json' },
  { uri: 'compliance://schemas/report', name: 'Report Schema', file: 'schemas/report.schema.json' },
  { uri: 'compliance://sources/registry', name: 'Source Registry', file: 'sources/registry.json' }
];

const tools = [
  {
    name: 'check_product',
    description: 'Scan a local product directory (codebase, configs, docs, dependencies) and check for compliance, security, and AI-governance violations.',
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    inputSchema: {
      type: 'object',
      required: ['directory'],
      properties: {
        directory: { type: 'string', description: 'Path to the product directory to scan.' },
        packs: { type: 'array', items: { type: 'string' }, description: 'Policy packs to apply (defaults to all installed packs).' },
        jurisdiction: { type: 'string', description: 'Optional target jurisdiction (e.g. EU, US).' },
        systemRole: { type: 'string', enum: ['provider', 'deployer', 'importer', 'distributor', 'internal'] },
        riskTier: { type: 'string', enum: ['low', 'medium', 'high'] },
        reviewReference: { type: 'string' },
        changeSummaryReference: { type: 'string' },
        ciRunReference: { type: 'string' },
        format: { type: 'string', enum: ['json', 'markdown', 'sarif'], default: 'json' }
      }
    }
  },
  {
    name: 'check_change',
    description: 'Evaluate a structured change payload (from git, PR, CI, or IDE) against compliance policies.',
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    inputSchema: {
      type: 'object',
      required: ['change'],
      properties: {
        change: { type: 'object', description: 'Change envelope matching schemas/change.schema.json.' },
        packs: { type: 'array', items: { type: 'string' } },
        policiesDir: { type: 'string' },
        format: { type: 'string', enum: ['json', 'markdown', 'sarif'], default: 'json' }
      }
    }
  },
  {
    name: 'list_policies',
    description: 'List compliance policies and policy packs available for checking products and changes.',
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        packs: { type: 'array', items: { type: 'string' } },
        status: { type: 'string', enum: ['active', 'draft', 'retired'] }
      }
    }
  },
  {
    name: 'get_source_registry',
    description: 'List tracked external regulatory and framework sources (e.g. EU AI Act, NIST AI RMF) and their cached refresh status.',
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    inputSchema: {
      type: 'object',
      properties: {}
    }
  },
  {
    name: 'validate_policy',
    description: 'Validate a candidate compliance policy JSON document against the policy compiler and source registry.',
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    inputSchema: {
      type: 'object',
      required: ['policy'],
      properties: {
        policy: { type: 'object', description: 'Policy JSON object matching schemas/policy.schema.json.' }
      }
    }
  },
  {
    name: 'explain_policy',
    description: 'Return the full rule definition, check predicate, remediation guidance, and source references for a rule ID.',
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    inputSchema: {
      type: 'object',
      required: ['ruleId'],
      properties: {
        ruleId: { type: 'string', description: 'Policy identifier (e.g. AI-002, SEC-001, PROCESS-001).' }
      }
    }
  },
  {
    name: 'search_source_controls',
    description: 'Search controls, requirements, or legal sections inside a cached regulatory or framework source (e.g. nist-ssdf, nist-ai-rmf, nist-csf-2, owasp-asvs, eu-gdpr).',
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    inputSchema: {
      type: 'object',
      required: ['sourceId'],
      properties: {
        sourceId: { type: 'string', description: 'Source ID from sources/registry.json.' },
        query: { type: 'string', description: 'Optional keyword or control ID filter.' },
        limit: { type: 'integer', minimum: 1, maximum: 50, default: 10 }
      }
    }
  }
];

async function callTool(name, args = {}) {
  switch (name) {
    case 'check_product': {
      if (!args || typeof args.directory !== 'string' || !args.directory.trim()) {
        throw new TypeError('directory must be a non-empty string');
      }
      const evidence = {};
      if (args.reviewReference !== undefined) evidence.reviewReference = args.reviewReference;
      if (args.changeSummaryReference !== undefined) evidence.changeSummaryReference = args.changeSummaryReference;
      if (args.ciRunReference !== undefined) evidence.ciRunReference = args.ciRunReference;
      const { change, report } = await assessProduct(args.directory, {
        packs: args.packs,
        jurisdiction: args.jurisdiction,
        systemRole: args.systemRole,
        riskTier: args.riskTier,
        evidence
      });
      const format = args.format ?? 'json';
      const productSummary = {
        repository: change.repository,
        fileCount: change.product.files.length,
        aiDetected: change.product.aiDetected,
        artifacts: change.product.artifacts,
        signals: change.product.signals
      };
      return {
        content: [{ type: 'text', text: formatReport(report, format) }],
        structuredContent: { report, productSummary }
      };
    }
    case 'check_change': {
      if (!args || !args.change || typeof args.change !== 'object') {
        throw new TypeError('change must be an object');
      }
      const report = runPipeline(args.change, { policiesDir: args.policiesDir, packs: args.packs });
      const format = args.format ?? 'json';
      return {
        content: [{ type: 'text', text: formatReport(report, format) }],
        structuredContent: { report }
      };
    }
    case 'list_policies': {
      const availablePacks = listPolicyPacks();
      const selectedPacks = args?.packs ?? availablePacks;
      let policies = listPolicyMetadata(selectedPacks);
      if (args?.status) policies = policies.filter(p => p.status === args.status);
      const payload = { availablePacks, policies };
      return {
        content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
        structuredContent: payload
      };
    }
    case 'get_source_registry': {
      const registry = JSON.parse(await readFile(path.join(root, 'sources/registry.json'), 'utf8'));
      const enriched = await Promise.all(registry.map(async entry => {
        try {
          const state = JSON.parse(await readFile(path.join(root, '.cache/sources', entry.id, 'state.json'), 'utf8'));
          return { ...entry, cacheState: { checkedAt: state.checkedAt, changedAt: state.changedAt, hash: state.hash } };
        } catch {
          return { ...entry, cacheState: null };
        }
      }));
      const payload = { sources: enriched };
      return {
        content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
        structuredContent: payload
      };
    }
    case 'validate_policy': {
      if (!args || !args.policy || typeof args.policy !== 'object' || Array.isArray(args.policy)) {
        throw new TypeError('policy must be an object');
      }
      let result;
      try {
        const compiled = compilePolicy(args.policy);
        const ids = readSourceIds();
        if (args.policy.sourceRefs.some(ref => !ids.has(ref.sourceId))) {
          throw new TypeError('Unknown policy source');
        }
        result = { valid: true, id: compiled.id, status: args.policy.status };
      } catch (error) {
        result = { valid: false, error: error.message };
      }
      return {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
        structuredContent: result
      };
    }
    case 'explain_policy': {
      if (!args || typeof args.ruleId !== 'string' || !args.ruleId.trim()) {
        throw new TypeError('ruleId must be a non-empty string');
      }
      const found = getPolicyDocument(args.ruleId.trim());
      if (!found) throw new TypeError(`Unknown ruleId: ${args.ruleId}`);
      const registry = JSON.parse(await readFile(path.join(root, 'sources/registry.json'), 'utf8'));
      const sourceIndex = new Map(registry.map(s => [s.id, s]));
      const resolvedSources = (found.policy.sourceRefs ?? []).map(ref => ({
        ...ref,
        source: sourceIndex.get(ref.sourceId) ?? null
      }));
      const payload = { pack: found.pack, policy: found.policy, resolvedSources };
      return {
        content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
        structuredContent: payload
      };
    }
    case 'search_source_controls': {
      const payload = await searchSourceControls({
        sourceId: args?.sourceId,
        query: args?.query ?? '',
        limit: args?.limit ?? 10
      });
      return {
        content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
        structuredContent: payload
      };
    }
    default:
      throw Object.assign(new Error(`Unknown tool: ${name}`), { code: -32602 });
  }
}

/** Process a single JSON-RPC 2.0 MCP message and return a response object (or null for notifications). */
export async function handleRpcMessage(message) {
  if (!message || typeof message !== 'object' || message.jsonrpc !== '2.0' || typeof message.method !== 'string') {
    return {
      jsonrpc: '2.0',
      id: message?.id ?? null,
      error: { code: -32600, message: 'Invalid Request' }
    };
  }
  const hasId = Object.prototype.hasOwnProperty.call(message, 'id') && message.id !== undefined;
  if (!hasId) return null;

  const { id, method, params = {} } = message;
  try {
    switch (method) {
      case 'initialize': {
        const requested = params?.protocolVersion;
        const protocolVersion = supportedProtocolVersions.includes(requested)
          ? requested
          : supportedProtocolVersions[0];
        return {
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion,
            capabilities: { tools: {}, resources: {} },
            serverInfo: { name: 'universal-compliance-intelligence-layer', version: '0.1.0' }
          }
        };
      }
      case 'ping':
        return { jsonrpc: '2.0', id, result: {} };
      case 'tools/list':
        return { jsonrpc: '2.0', id, result: { tools } };
      case 'resources/list':
        return {
          jsonrpc: '2.0',
          id,
          result: {
            resources: resourceDefinitions.map(({ uri, name }) => ({
              uri,
              name,
              mimeType: 'application/json'
            }))
          }
        };
      case 'resources/read': {
        const entry = resourceDefinitions.find(r => r.uri === params?.uri);
        if (!entry) return { jsonrpc: '2.0', id, error: { code: -32602, message: `Unknown resource: ${params?.uri}` } };
        const text = await readFile(path.join(root, entry.file), 'utf8');
        return {
          jsonrpc: '2.0',
          id,
          result: { contents: [{ uri: entry.uri, mimeType: 'application/json', text }] }
        };
      }
      case 'tools/call': {
        if (!params || typeof params.name !== 'string') {
          return { jsonrpc: '2.0', id, error: { code: -32602, message: 'Missing tool name' } };
        }
        try {
          const result = await callTool(params.name, params.arguments);
          return { jsonrpc: '2.0', id, result };
        } catch (error) {
          if (error.code === -32602) {
            return { jsonrpc: '2.0', id, error: { code: -32602, message: error.message } };
          }
          return {
            jsonrpc: '2.0',
            id,
            result: { isError: true, content: [{ type: 'text', text: error.message }] }
          };
        }
      }
      default:
        return { jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } };
    }
  } catch (error) {
    return { jsonrpc: '2.0', id, error: { code: -32603, message: error.message } };
  }
}

/** Start the newline-delimited JSON-RPC 2.0 MCP server on stdio. */
export function startStdioServer(input = process.stdin, output = process.stdout) {
  let buffer = '';
  const write = payload => output.write(`${JSON.stringify(payload)}\n`);
  input.setEncoding('utf8');
  input.on('data', async chunk => {
    buffer += chunk;
    let newlineIndex = buffer.indexOf('\n');
    while (newlineIndex !== -1) {
      const line = buffer.slice(0, newlineIndex).trim();
      buffer = buffer.slice(newlineIndex + 1);
      if (line) {
        let message;
        try {
          message = JSON.parse(line);
        } catch {
          write({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
          newlineIndex = buffer.indexOf('\n');
          continue;
        }
        const response = await handleRpcMessage(message);
        if (response) write(response);
      }
      newlineIndex = buffer.indexOf('\n');
    }
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  startStdioServer();
}
