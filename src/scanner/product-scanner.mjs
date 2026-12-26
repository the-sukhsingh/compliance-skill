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
const telemetryPackages = new Set([
  'posthog-js', 'posthog-node', '@sentry/node', '@sentry/browser', 'mixpanel',
  'amplitude', '@amplitude/analytics-browser', 'segment', '@segment/analytics-node',
  'analytics', 'react-ga4', '@vercel/analytics', 'datadog-rum'
]);
const configAllowedKeys = new Set([
  'packs', 'jurisdiction', 'systemRole', 'riskTier', 'repository', 'ignorePaths', 'waivers', 'evidence'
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
const envFilePattern = /(?:^|\/)\.env(?:\.[^.]+)?$/i;
const envTemplatePattern = /(?:^|\/)\.env\.(?:example|sample|template)$/i;

function tryGit(cwd, args) {
  try {
    return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
}

function compileIgnoreMatcher(patterns = []) {
  if (!Array.isArray(patterns) || patterns.some(p => typeof p !== 'string' || !p.trim())) {
    throw new TypeError('ignorePaths must be an array of non-empty strings');
  }
  const regexes = patterns.map(pattern => {
    const clean = pattern.replace(/\\/g, '/').replace(/^\.\//, '');
    const escaped = clean.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
    return new RegExp(`^${escaped}(?:/.*)?$`);
  });
  return rel => regexes.some(rx => rx.test(rel));
}

async function loadProductConfig(rootDir) {
  const configPath = path.join(rootDir, '.compliance.json');
  let raw;
  try {
    raw = await readFile(configPath, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return {};
    throw error;
  }
  const parsed = JSON.parse(raw);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new TypeError('Invalid .compliance.json: expected an object');
  }
  for (const key of Object.keys(parsed)) {
    if (!configAllowedKeys.has(key)) throw new TypeError(`Unknown .compliance.json key: ${key}`);
  }
  return parsed;
}

async function walkFiles(rootDir, isIgnored = () => false, maxFiles = 5000) {
  const files = [];
  async function visit(dir, relPrefix) {
    if (files.length >= maxFiles) return;
    const entries = await readdir(dir, { withFileTypes: true });
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const entry of entries) {
      if (files.length >= maxFiles) break;
      const rel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
      if (isIgnored(rel)) continue;
      if (entry.isDirectory()) {
        if (!ignoredDirs.has(entry.name)) await visit(path.join(dir, entry.name), rel);
      } else if (entry.isFile()) {
        files.push(rel);
      }
    }
  }
  await visit(rootDir, '');
  return files;
}

async function extractDependencies(rootDir, files) {
  const deps = new Set();
  const unpinned = [];
  if (files.includes('package.json')) {
    try {
      const pkg = JSON.parse(await readFile(path.join(rootDir, 'package.json'), 'utf8'));
      for (const section of [pkg.dependencies, pkg.devDependencies, pkg.peerDependencies]) {
        if (section && typeof section === 'object') {
          for (const [name, spec] of Object.entries(section)) {
            deps.add(name);
            if (typeof spec === 'string' && /^(\*|latest|x)$/i.test(spec.trim())) {
              unpinned.push(`${name}@${spec}`);
            }
          }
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
        if (match) {
          deps.add(match[1].toLowerCase());
          if (!/[=<>~!]/.test(clean)) unpinned.push(match[1]);
        }
      }
    } catch { /* ignore */ }
  }
  return { dependencies: [...deps].sort(), unpinnedDependencies: unpinned.sort() };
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
    tests: has(testPathPattern),
    lockfile: files.some(file => lockFiles.has(path.basename(file)))
  };
}

async function scanSignals(rootDir, files) {
  const hardcodedSecrets = [];
  const insecureHttpUrls = [];
  const dynamicCodeExec = [];
  const committedEnvFiles = [];
  for (const rel of files) {
    if (envFilePattern.test(rel) && !envTemplatePattern.test(rel)) {
      committedEnvFiles.push(rel);
    }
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
  return { hardcodedSecrets, insecureHttpUrls, dynamicCodeExec, committedEnvFiles };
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

async function scanProductWithConfig(directory, options = {}) {
  const absDir = path.resolve(directory);
  const dirStat = await stat(absDir).catch(() => null);
  if (!dirStat || !dirStat.isDirectory()) {
    throw new TypeError(`Product directory not found: ${directory}`);
  }

  const config = await loadProductConfig(absDir);
  const isIgnored = compileIgnoreMatcher(options.ignorePaths ?? config.ignorePaths ?? []);
  const files = await walkFiles(absDir, isIgnored);
  const { dependencies, unpinnedDependencies } = await extractDependencies(absDir, files);
  const artifacts = detectArtifacts(files);
  const signals = { ...(await scanSignals(absDir, files)), unpinnedDependencies };
  const aiDetected = artifacts.modelCard || dependencies.some(dep => aiPackages.has(dep.toLowerCase()));
  const telemetryDetected = dependencies.some(dep => telemetryPackages.has(dep.toLowerCase()));

  const gitStatus = tryGit(absDir, ['status', '--porcelain']);
  const changedPaths = options.changedPaths ?? (gitStatus
    ? gitStatus.split(/\r?\n/).map(line => line.slice(3).trim()).filter(Boolean)
    : []);
  const repository = options.repository ?? config.repository ?? await inferRepository(absDir, files);
  const author = options.author !== undefined ? options.author : (tryGit(absDir, ['log', '-1', '--format=%an']) || null);

  return {
    config,
    change: normalizeChange({
      schemaVersion: '1.0',
      id: options.id ?? `scan-${path.basename(absDir)}`,
      source: options.source ?? 'cli',
      repository,
      assessedAt: options.assessedAt ?? new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
      author,
      reviewer: options.reviewer ?? null,
      aiAssisted: options.aiAssisted ?? null,
      riskTier: options.riskTier ?? config.riskTier ?? (aiDetected ? 'medium' : null),
      jurisdiction: options.jurisdiction ?? config.jurisdiction ?? null,
      systemRole: options.systemRole ?? config.systemRole ?? null,
      changedPaths,
      evidence: { ...(config.evidence ?? {}), ...(options.evidence ?? {}) },
      product: {
        files,
        dependencies,
        aiDetected,
        telemetryDetected,
        artifacts,
        signals
      }
    })
  };
}

/** Scan a local product directory and construct a normalized change envelope with product signals. */
export async function scanProduct(directory, options = {}) {
  const { change } = await scanProductWithConfig(directory, options);
  return change;
}

/** Scan a product directory and evaluate it against compliance policy packs. */
export async function assessProduct(directory, { packs, policiesDir, rules, waivers, ...scanOptions } = {}) {
  const { config, change } = await scanProductWithConfig(directory, scanOptions);
  const selectedPacks = packs ?? config.packs ?? listPolicyPacks();
  const activeWaivers = waivers ?? config.waivers ?? [];
  const report = runPipeline(change, {
    rules,
    policiesDir,
    packs: policiesDir || rules ? undefined : selectedPacks,
    waivers: activeWaivers
  });
  return { change, report };
}
