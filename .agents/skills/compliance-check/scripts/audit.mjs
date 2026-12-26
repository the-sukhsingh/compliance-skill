#!/usr/bin/env node
import { readFile, writeFile, access } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const defaultRoot = fileURLToPath(new URL('../../../../', import.meta.url));
const engineRoot = process.env.COMPLIANCE_ENGINE_DIR
  ? path.resolve(process.env.COMPLIANCE_ENGINE_DIR)
  : defaultRoot;

const importEngine = rel => import(pathToFileURL(path.join(engineRoot, rel)).href);

const [
  { runPipeline },
  { compilePolicy, readSourceIds },
  { getPolicyDocument, listPolicyMetadata, listPolicyPacks },
  { formatReport },
  { assessProduct },
  { refreshSources },
  { searchSourceControls }
] = await Promise.all([
  importEngine('src/engine/pipeline.mjs'),
  importEngine('src/policies/compile.mjs'),
  importEngine('src/policies/registry.mjs'),
  importEngine('src/reporting/formatters.mjs'),
  importEngine('src/scanner/product-scanner.mjs'),
  importEngine('src/sources/refresh.mjs'),
  importEngine('src/sources/search.mjs')
]);

const severityRank = { low: 1, medium: 2, high: 3 };
const usage = [
  'Usage: node audit.mjs <command> [options]',
  '',
  'Commands:',
  '  --scan <dir>               Scan a product directory (with optional --jurisdiction, --packs, --system-role, --risk-tier, --format, --fail-on)',
  '  --change <file | ->        Assess a change JSON envelope from file or stdin',
  '  --list-policies            List available packs and rules',
  '  --explain <ruleId>         Show full policy definition and resolved sources',
  '  --validate-policy <file>   Validate a policy JSON file against compiler and source registry',
  '  --list-sources             List all tracked regulatory/framework sources and cache status',
  '  --refresh-sources          Fetch and cache snapshots from sources/registry.json (--source <id>)',
  '  --search-source <id>       Search controls/sections in a cached source (--query, --limit)',
  '  --init-config <dir>        Create a starter .compliance.json in <dir> (--force to overwrite)'
].join('\n');

function parseArgs(argv) {
  const opts = {
    mode: null,
    target: null,
    packs: undefined,
    policiesDir: undefined,
    jurisdiction: undefined,
    systemRole: undefined,
    riskTier: undefined,
    format: 'json',
    failOn: null,
    query: '',
    limit: 10,
    source: null,
    cacheDir: path.join(engineRoot, '.cache/sources'),
    force: false
  };
  const take = (flag, arg) => (arg.includes('=') ? arg.slice(arg.indexOf('=') + 1) : argv[++i])
    ?? (() => { throw new Error(`Missing value for ${flag}`); })();

  for (var i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') { opts.mode = 'help'; return opts; }
    if (arg === '--scan' || arg.startsWith('--scan=')) { opts.mode = 'scan'; opts.target = take('--scan', arg); }
    else if (arg === '--change' || arg.startsWith('--change=')) { opts.mode = 'change'; opts.target = take('--change', arg); }
    else if (arg === '--list-policies') { opts.mode = 'list-policies'; }
    else if (arg === '--explain' || arg.startsWith('--explain=')) { opts.mode = 'explain'; opts.target = take('--explain', arg); }
    else if (arg === '--validate-policy' || arg.startsWith('--validate-policy=')) { opts.mode = 'validate-policy'; opts.target = take('--validate-policy', arg); }
    else if (arg === '--list-sources') { opts.mode = 'list-sources'; }
    else if (arg === '--refresh-sources') { opts.mode = 'refresh-sources'; }
    else if (arg === '--search-source' || arg.startsWith('--search-source=')) { opts.mode = 'search-source'; opts.target = take('--search-source', arg); }
    else if (arg === '--init-config' || arg.startsWith('--init-config=')) { opts.mode = 'init-config'; opts.target = take('--init-config', arg); }
    else if (arg === '--packs' || arg.startsWith('--packs=')) { opts.packs = take('--packs', arg).split(',').map(s => s.trim()).filter(Boolean); }
    else if (arg === '--policies' || arg.startsWith('--policies=')) { opts.policiesDir = take('--policies', arg); }
    else if (arg === '--jurisdiction' || arg.startsWith('--jurisdiction=')) { opts.jurisdiction = take('--jurisdiction', arg); }
    else if (arg === '--system-role' || arg.startsWith('--system-role=')) { opts.systemRole = take('--system-role', arg); }
    else if (arg === '--risk-tier' || arg.startsWith('--risk-tier=')) { opts.riskTier = take('--risk-tier', arg); }
    else if (arg === '--format' || arg.startsWith('--format=')) { opts.format = take('--format', arg); }
    else if (arg === '--fail-on' || arg.startsWith('--fail-on=')) { opts.failOn = take('--fail-on', arg); }
    else if (arg === '--query' || arg.startsWith('--query=')) { opts.query = take('--query', arg); }
    else if (arg === '--limit' || arg.startsWith('--limit=')) { opts.limit = Number(take('--limit', arg)); }
    else if (arg === '--source' || arg.startsWith('--source=')) { opts.source = take('--source', arg); }
    else if (arg === '--cache-dir' || arg.startsWith('--cache-dir=')) { opts.cacheDir = path.resolve(take('--cache-dir', arg)); }
    else if (arg === '--force') { opts.force = true; }
    else throw new Error(`Unknown argument: ${arg}`);
  }
  return opts;
}

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8');
}

try {
  const opts = parseArgs(process.argv.slice(2));
  if (!opts.mode || opts.mode === 'help') {
    process.stdout.write(`${usage}\n`);
  } else if (opts.mode === 'scan') {
    const { report } = await assessProduct(opts.target, {
      packs: opts.packs,
      policiesDir: opts.policiesDir,
      jurisdiction: opts.jurisdiction,
      systemRole: opts.systemRole,
      riskTier: opts.riskTier
    });
    process.stdout.write(`${formatReport(report, opts.format)}\n`);
    if (opts.failOn && report.findings.some(f => severityRank[f.severity] >= severityRank[opts.failOn])) {
      process.exitCode = 2;
    }
  } else if (opts.mode === 'change') {
    const raw = opts.target === '-' ? await readStdin() : await readFile(opts.target, 'utf8');
    const report = runPipeline(JSON.parse(raw), { policiesDir: opts.policiesDir, packs: opts.packs });
    process.stdout.write(`${formatReport(report, opts.format)}\n`);
    if (opts.failOn && report.findings.some(f => severityRank[f.severity] >= severityRank[opts.failOn])) {
      process.exitCode = 2;
    }
  } else if (opts.mode === 'list-policies') {
    const availablePacks = listPolicyPacks();
    const policies = listPolicyMetadata(opts.packs ?? availablePacks);
    process.stdout.write(`${JSON.stringify({ availablePacks, policies }, null, 2)}\n`);
  } else if (opts.mode === 'explain') {
    const found = getPolicyDocument(opts.target);
    if (!found) throw new Error(`Unknown ruleId: ${opts.target}`);
    process.stdout.write(`${JSON.stringify(found, null, 2)}\n`);
  } else if (opts.mode === 'validate-policy') {
    const policy = JSON.parse(await readFile(opts.target, 'utf8'));
    const compiled = compilePolicy(policy);
    const ids = readSourceIds();
    if (policy.sourceRefs.some(ref => !ids.has(ref.sourceId))) {
      throw new TypeError('Unknown policy source');
    }
    process.stdout.write(`${JSON.stringify({ valid: true, id: compiled.id, status: policy.status }, null, 2)}\n`);
  } else if (opts.mode === 'list-sources') {
    const reg = JSON.parse(await readFile(path.join(engineRoot, 'sources/registry.json'), 'utf8'));
    const enriched = await Promise.all(reg.map(async entry => {
      try {
        const state = JSON.parse(await readFile(path.join(opts.cacheDir, entry.id, 'state.json'), 'utf8'));
        return { ...entry, cacheState: { checkedAt: state.checkedAt, changedAt: state.changedAt, hash: state.hash } };
      } catch {
        return { ...entry, cacheState: null };
      }
    }));
    process.stdout.write(`${JSON.stringify(enriched, null, 2)}\n`);
  } else if (opts.mode === 'refresh-sources') {
    const reg = JSON.parse(await readFile(path.join(engineRoot, 'sources/registry.json'), 'utf8'));
    const selected = opts.source ? reg.filter(s => s.id === opts.source) : reg;
    if (opts.source && !selected.length) throw new Error(`Unknown sourceId: ${opts.source}`);
    const results = await refreshSources({ registry: selected, directory: opts.cacheDir });
    process.stdout.write(`${JSON.stringify(results, null, 2)}\n`);
    if (results.some(r => r.error)) process.exitCode = 1;
  } else if (opts.mode === 'search-source') {
    const res = await searchSourceControls({
      sourceId: opts.target,
      query: opts.query,
      limit: opts.limit,
      cacheDir: opts.cacheDir
    });
    process.stdout.write(`${JSON.stringify(res, null, 2)}\n`);
  } else if (opts.mode === 'init-config') {
    const dest = path.join(path.resolve(opts.target), '.compliance.json');
    const exists = await access(dest).then(() => true, () => false);
    if (exists && !opts.force) throw new Error(`.compliance.json already exists at ${dest} (use --force to overwrite)`);
    const starter = {
      packs: opts.packs ?? ['product-security', 'ai-governance', 'data-privacy'],
      ...(opts.jurisdiction ? { jurisdiction: opts.jurisdiction } : {}),
      ...(opts.systemRole ? { systemRole: opts.systemRole } : {}),
      ...(opts.riskTier ? { riskTier: opts.riskTier } : {}),
      ignorePaths: ['vendor', 'fixtures'],
      waivers: []
    };
    await writeFile(dest, `${JSON.stringify(starter, null, 2)}\n`);
    process.stdout.write(`${JSON.stringify({ created: dest, config: starter }, null, 2)}\n`);
  }
} catch (error) {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
}
