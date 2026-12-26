import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isUtcTimestamp } from '../src/contracts/time.mjs';
import { runPipeline } from '../src/engine/pipeline.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const readJson = rel => readFile(path.join(root, rel), 'utf8').then(JSON.parse);

async function collectJsonFiles(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...await collectJsonFiles(full));
    else if (entry.name.endsWith('.json')) files.push(full);
  }
  return files;
}

function matchesType(value, expected) {
  if (Array.isArray(expected)) return expected.some(t => matchesType(value, t));
  if (expected === 'null') return value === null;
  if (expected === 'array') return Array.isArray(value);
  if (expected === 'object') return value !== null && typeof value === 'object' && !Array.isArray(value);
  if (expected === 'integer') return Number.isInteger(value);
  return typeof value === expected;
}

function resolveRef(ref, rootSchema) {
  if (!ref.startsWith('#/')) throw new Error(`Unsupported $ref: ${ref}`);
  return ref.slice(2).split('/').reduce((node, key) => node?.[key], rootSchema);
}

function validateSchema(value, schema, rootSchema = schema, loc = '$') {
  if (schema.$ref) return validateSchema(value, resolveRef(schema.$ref, rootSchema), rootSchema, loc);
  if (schema.oneOf) {
    const matches = schema.oneOf.filter(branch => validateSchema(value, branch, rootSchema, loc).length === 0);
    return matches.length === 1 ? [] : [`${loc}: expected exactly one oneOf match, got ${matches.length}`];
  }
  const errors = [];
  if (schema.type !== undefined && !matchesType(value, schema.type)) {
    return [`${loc}: expected type ${JSON.stringify(schema.type)}`];
  }
  if ('const' in schema && value !== schema.const) errors.push(`${loc}: expected const ${JSON.stringify(schema.const)}`);
  if (schema.enum && !schema.enum.includes(value)) errors.push(`${loc}: expected one of ${JSON.stringify(schema.enum)}`);
  if (typeof value === 'string') {
    if (schema.minLength !== undefined && value.length < schema.minLength) errors.push(`${loc}: shorter than ${schema.minLength}`);
    if (schema.pattern !== undefined && !new RegExp(schema.pattern).test(value)) errors.push(`${loc}: failed pattern ${schema.pattern}`);
    if (schema.format === 'date-time' && !isUtcTimestamp(value)) errors.push(`${loc}: invalid date-time`);
  }
  if (typeof value === 'number' && schema.minimum !== undefined && value < schema.minimum) {
    errors.push(`${loc}: below minimum ${schema.minimum}`);
  }
  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) errors.push(`${loc}: fewer than ${schema.minItems} items`);
    if (schema.uniqueItems && new Set(value.map(v => JSON.stringify(v))).size !== value.length) {
      errors.push(`${loc}: items must be unique`);
    }
    if (schema.items) {
      value.forEach((item, index) => errors.push(...validateSchema(item, schema.items, rootSchema, `${loc}[${index}]`)));
    }
  }
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    const keys = Object.keys(value);
    if (schema.minProperties !== undefined && keys.length < schema.minProperties) {
      errors.push(`${loc}: fewer than ${schema.minProperties} properties`);
    }
    for (const req of schema.required ?? []) {
      if (!(req in value)) errors.push(`${loc}: missing required ${req}`);
    }
    for (const key of keys) {
      if (schema.properties && key in schema.properties) {
        errors.push(...validateSchema(value[key], schema.properties[key], rootSchema, `${loc}.${key}`));
      } else if (schema.additionalProperties === false) {
        errors.push(`${loc}: unexpected property ${key}`);
      }
    }
  }
  return errors;
}

test('example change, policies, and generated reports conform to JSON Schemas', async () => {
  const [changeSchema, policySchema, reportSchema, exampleChange] = await Promise.all([
    readJson('schemas/change.schema.json'),
    readJson('schemas/policy.schema.json'),
    readJson('schemas/report.schema.json'),
    readJson('examples/change.json')
  ]);

  assert.deepEqual(validateSchema(exampleChange, changeSchema), []);

  const policyFiles = await collectJsonFiles(path.join(root, 'policies'));
  for (const fullPath of policyFiles) {
    const policy = JSON.parse(await readFile(fullPath, 'utf8'));
    assert.deepEqual(validateSchema(policy, policySchema), [], `Policy ${path.relative(root, fullPath)} failed schema`);
  }

  const reportWithFindings = runPipeline(exampleChange);
  assert.deepEqual(validateSchema(reportWithFindings, reportSchema), []);

  const cleanReport = runPipeline({
    ...exampleChange,
    author: 'alice',
    reviewer: 'bob',
    aiAssisted: true,
    riskTier: 'medium',
    changedPaths: ['src/cli.mjs'],
    evidence: {
      reviewReference: 'rev-1',
      changeSummaryReference: 'sum-1',
      ciRunReference: 'ci-1',
      reviewScope: 'full'
    }
  });
  assert.deepEqual(validateSchema(cleanReport, reportSchema), []);
});

test('expanded change and composite policy fixtures validate against schemas', async () => {
  const [changeSchema, policySchema, basePolicy] = await Promise.all([
    readJson('schemas/change.schema.json'),
    readJson('schemas/policy.schema.json'),
    readJson('policies/process-001.json')
  ]);

  const extendedChange = {
    schemaVersion: '1.0',
    id: 'c-ext',
    source: 'pull_request',
    repository: 'example/service',
    assessedAt: '2026-06-01T12:00:00.000Z',
    author: 'alice',
    reviewer: 'bob',
    aiAssisted: true,
    riskTier: 'high',
    changedPaths: ['src/auth/login.mjs'],
    evidence: {
      reviewReference: 'PR-123',
      changeSummaryReference: 'sum-123',
      ciRunReference: 'run-99',
      reviewScope: 'security'
    }
  };
  assert.deepEqual(validateSchema(extendedChange, changeSchema), []);
  assert.ok(validateSchema({ ...extendedChange, riskTier: 'urgent' }, changeSchema).length > 0);

  const compositePolicy = {
    ...basePolicy,
    id: 'SEC-001',
    check: {
      allOf: [
        { field: 'changedPaths', operator: 'matches_regex', value: '^src/auth/' },
        {
          anyOf: [
            { field: 'reviewer', operator: 'equals', otherField: 'author' },
            { not: { field: 'evidence.ciRunReference', operator: 'min_length', value: 4 } }
          ]
        }
      ]
    }
  };
  assert.deepEqual(validateSchema(compositePolicy, policySchema), []);
  assert.ok(validateSchema({ ...compositePolicy, check: { allOf: [] } }, policySchema).length > 0);
});
