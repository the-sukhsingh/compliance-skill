import { readdir, readFile, stat } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { runPipeline } from '../engine/pipeline.mjs';
import { normalizeChange } from '../integration/json-adapter.mjs';
import { listPolicyPacks } from '../policies/registry.mjs';

const ignoredDirs = new Set([
  '.git', 'node_modules', 'dist', 'build', '.cache', 'coverage', '.next', '.venv', '__pycache__'
]);
const codeExtensions = new Set([
  '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.py', '.go', '.java', '.rb', '.php', '.env', '.yaml', '.yml', '.json', '.toml'
]);
const lockFiles = new Set(['package-lock.json', 'pnpm-lock.yaml', 'yarn.lock', 'poetry.lock', 'Cargo.lock']);
const testPathPattern = /^(?:tests?|__tests__|spec)\/|\.(?:test|spec)\.[a-z0-9]+$/i;
const aiPackages = new Set([
  'openai', '@anthropic-ai/sdk', 'anthropic', '@google/genai', '@google/generative-ai',
  'google-generativeai', 'langchain', '@langchain/core', 'transformers', 'torch',
  'tensorflow', 'llama-index', 'llamaindex', 'ollama', 'cohere', 'mistralai',
  '@ai-sdk/openai', 'ai'
]);

const secretPatterns = [
  /AKIA[0-9A-Z]{16}/,
  /\bgh[pousr]_[A-Za-z0-9_]{20,}\b/,
  /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/,
  /\bsk-(?:proj-|ant-)?[A-Za-z0-9_-]{20,}\b/,
  /(?:password|passwd|api_secret|secret_key|private_key)\s*[:=]\s*['"][^'"\s]{8,}['"]/i
];
const insecureHttpPattern = /http:\/\/(?!(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]|example\.com|example\.org|schemas\.|json-schema\.org|www\.w3\.org)\b)[a-z0-9.-]+\b/i;
const dynamicExecPattern = /\b(?:eval|exec)\s*\(|\bnew\s+Function\s*\(/;

function tryGit(cwd, args) {
  try {
    return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
}

async function walkFiles(rootDir, maxFiles = 5000) {
  const files = [];
  async function visit(dir, relPrefix) {
    if (files.length >= maxFiles) return;
    const entries = await readdir(dir, { withFileTypes: true });
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const entry of entries) {
      if (files.length >= maxFiles) break;
      if (entry.isDirectory()) {
        if (!ignoredDirs.has(entry.name)) {
          await visit(path.join(dir, entry.name), relPrefix ? `${relPrefix}/${entry.name}` : entry.name);
        }
      } else if (entry.isFile()) {
        files.push(relPrefix ? `${relPrefix}/${entry.name}` : entry.name);
      }
    }
  }
  await visit(rootDir, '');
  return files;
}

async function extractDependencies(rootDir, files) {
  const deps = new Set();
  if (files.includes('package.json')) {
    try {
      const pkg = JSON.parse(await readFile(path.join(rootDir, 'package.json'), 'utf8'));
      for (const section of [pkg.dependencies, pkg.devDependencies, pkg.peerDependencies]) {
        if (section && typeof section === 'object') {
          for (const name of Object.keys(section)) deps.add(name);
        }
      }
    } catch { /* ignore malformed package.json */ }
  }
  if (files.includes('requirements.txt')) {
    try {
      const text = await readFile(path.join(rootDir, 'requirements.txt'), 'utf8');
      for (const line of text.split(/\r?\n/)) {
        const clean = line.trim();
        if (!clean || clean.startsWith('#') || clean.startsWith('-')) continue;
        const match = clean.match(/^([a-zA-Z0-9_.-]+)/);
        if (match) deps.add(match[1].toLowerCase());
      }
    } catch { /* ignore */ }
  }
  return [...deps].sort();
}

function detectArtifacts(files) {
  const has = regex => files.some(file => regex.test(file));
  return {
    readme: has(/^(?:.*\/)?readme(?:\.[a-z0-9]+)?$/i),
    license: has(/^(?:.*\/)?(?:license|copying)(?:\.[a-z0-9]+)?$/i),
    securityPolicy: has(/^(?:.*\/)?security(?:\.[a-z0-9]+)?$/i),
    privacyPolicy: has(/^(?:.*\/)?privacy(?:[-_.]policy)?(?:\.[a-z0-9]+)?$/i),
    modelCard: has(/^(?:.*\/)?model[-_.]?card(?:\.[a-z0-9]+)?$/i),
    ciConfig: has(/^(?:\.github\/workflows\/.+\.ya?ml|\.gitlab-ci\.yml|azure-pipelines\.yml|\.circleci\/config\.yml)$/i),
    tests: has(testPathPattern)
  };
}

async function scanSignals(rootDir, files) {
  const hardcodedSecrets = [];
  const insecureHttpUrls = [];
  const dynamicCodeExec = [];
  for (const rel of files) {
    const base = path.basename(rel);
    const ext = path.extname(rel).toLowerCase();
    if (lockFiles.has(base) || testPathPattern.test(rel)) continue;
    if (!codeExtensions.has(ext) && !base.startsWith('.env')) continue;
    const full = path.join(rootDir, rel);
    let info;
    try { info = await stat(full); } catch { continue; }
    if (info.size > 256 * 1024) continue;
    let text;
    try { text = await readFile(full, 'utf8'); } catch { continue; }
    if (secretPatterns.some(rx => rx.test(text))) hardcodedSecrets.push(rel);
    if (insecureHttpPattern.test(text)) insecureHttpUrls.push(rel);
    if (['.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.py'].includes(ext) && dynamicExecPattern.test(text)) {
      dynamicCodeExec.push(rel);
    }
  }
  return { hardcodedSecrets, insecureHttpUrls, dynamicCodeExec };
}

async function inferRepository(rootDir, files) {
  if (files.includes('package.json')) {
    try {
      const pkg = JSON.parse(await readFile(path.join(rootDir, 'package.json'), 'utf8'));
      if (typeof pkg.name === 'string' && pkg.name.trim()) return pkg.name.trim();
    } catch { /* ignore */ }
  }
  const remote = tryGit(rootDir, ['remote', 'get-url', 'origin']);
  if (remote) {
    const cleaned = remote.replace(/\.git$/, '').split(/[:/]/).slice(-2).join('/');
    if (cleaned) return cleaned;
  }
  return path.basename(rootDir) || 'local-product';
}

/** Scan a local product directory and construct a normalized change envelope with product signals. */
export async function scanProduct(directory, options = {}) {
  const absDir = path.resolve(directory);
  const dirStat = await stat(absDir).catch(() => null);
  if (!dirStat || !dirStat.isDirectory()) {
    throw new TypeError(`Product directory not found: ${directory}`);
  }

  const files = await walkFiles(absDir);
  const dependencies = await extractDependencies(absDir, files);
  const artifacts = detectArtifacts(files);
  const signals = await scanSignals(absDir, files);
  const aiDetected = artifacts.modelCard || dependencies.some(dep => aiPackages.has(dep.toLowerCase()));

  const gitStatus = tryGit(absDir, ['status', '--porcelain']);
  const changedPaths = options.changedPaths ?? (gitStatus
    ? gitStatus.split(/\r?\n/).map(line => line.slice(3).trim()).filter(Boolean)
    : []);
  const repository = options.repository ?? await inferRepository(absDir, files);
  const author = options.author !== undefined ? options.author : (tryGit(absDir, ['log', '-1', '--format=%an']) || null);

  return normalizeChange({
    schemaVersion: '1.0',
    id: options.id ?? `scan-${path.basename(absDir)}`,
    source: options.source ?? 'cli',
    repository,
    assessedAt: options.assessedAt ?? new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    author,
    reviewer: options.reviewer ?? null,
    aiAssisted: options.aiAssisted ?? null,
    riskTier: options.riskTier ?? (aiDetected ? 'medium' : null),
    jurisdiction: options.jurisdiction ?? null,
    systemRole: options.systemRole ?? null,
    changedPaths,
    evidence: options.evidence ?? {},
    product: {
      files,
      dependencies,
      aiDetected,
      artifacts,
      signals
    }
  });
}

/** Scan a product directory and evaluate it against compliance policy packs. */
export async function assessProduct(directory, { packs = listPolicyPacks(), policiesDir, rules, ...scanOptions } = {}) {
  const change = await scanProduct(directory, scanOptions);
  const report = runPipeline(change, { rules, policiesDir, packs: policiesDir || rules ? undefined : packs });
  return { change, report };
}
