#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { runPipeline } from './engine/pipeline.mjs';
import { formatReport } from './reporting/formatters.mjs';
import { assessProduct } from './scanner/product-scanner.mjs';

const severityRank = { low: 1, medium: 2, high: 3 };
const formats = new Set(['json', 'sarif', 'markdown']);
const systemRoles = new Set(['provider', 'deployer', 'importer', 'distributor', 'internal']);
const usage = [
  'Usage: node src/cli.mjs [options] <change.json | ->',
  '       node src/cli.mjs --scan <product-dir> [options]',
  '',
  'Options:',
  '  --scan <dir>            Scan a local product directory and assess compliance',
  '  --packs <a,b>           Comma-separated policy packs under policies/packs/',
  '  --jurisdiction <code>   Target jurisdiction for scan (e.g. IN, EU, US-CA, UK)',
  '  --system-role <role>    AI/product role (provider|deployer|importer|distributor|internal)',
  '  --risk-tier <tier>      Override risk tier (low|medium|high)',
  '  --stdin                 Read change JSON from standard input',
  '  --policies <dir>        Load active policies from a custom directory',
  '  --format <fmt>          Output format: json (default), sarif, or markdown',
  '  --fail-on <severity>    Exit with code 2 if findings reach low|medium|high',
  '  -h, --help              Show this help message'
].join('\n');

function parseArgs(argv) {
  const options = {
    inputPath: null,
    scanDir: null,
    packs: undefined,
    jurisdiction: undefined,
    systemRole: undefined,
    riskTier: undefined,
    stdin: false,
    policiesDir: undefined,
    format: 'json',
    failOn: null,
    help: false
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') {
      options.help = true;
    } else if (arg === '--stdin') {
      options.stdin = true;
    } else if (arg === '--scan' || arg.startsWith('--scan=')) {
      const value = arg.includes('=') ? arg.slice('--scan='.length) : argv[++i];
      if (!value) throw new Error('Missing directory for --scan');
      options.scanDir = value;
    } else if (arg === '--packs' || arg.startsWith('--packs=')) {
      const value = arg.includes('=') ? arg.slice('--packs='.length) : argv[++i];
      if (!value) throw new Error('Missing pack list for --packs');
      options.packs = value.split(',').map(item => item.trim()).filter(Boolean);
    } else if (arg === '--jurisdiction' || arg.startsWith('--jurisdiction=')) {
      const value = arg.includes('=') ? arg.slice('--jurisdiction='.length) : argv[++i];
      if (!value) throw new Error('Missing code for --jurisdiction');
      options.jurisdiction = value;
    } else if (arg === '--system-role' || arg.startsWith('--system-role=')) {
      const value = arg.includes('=') ? arg.slice('--system-role='.length) : argv[++i];
      if (!systemRoles.has(value)) throw new Error('Invalid --system-role value');
      options.systemRole = value;
    } else if (arg === '--risk-tier' || arg.startsWith('--risk-tier=')) {
      const value = arg.includes('=') ? arg.slice('--risk-tier='.length) : argv[++i];
      if (!severityRank[value]) throw new Error('Invalid --risk-tier value (expected low, medium, or high)');
      options.riskTier = value;
    } else if (arg === '--policies' || arg.startsWith('--policies=')) {
      const value = arg.includes('=') ? arg.slice('--policies='.length) : argv[++i];
      if (!value) throw new Error('Missing directory for --policies');
      options.policiesDir = value;
    } else if (arg === '--format' || arg.startsWith('--format=')) {
      const value = arg.includes('=') ? arg.slice('--format='.length) : argv[++i];
      if (!formats.has(value)) throw new Error('Invalid --format value (expected json, sarif, or markdown)');
      options.format = value;
    } else if (arg === '--fail-on' || arg.startsWith('--fail-on=')) {
      const value = arg.includes('=') ? arg.slice('--fail-on='.length) : argv[++i];
      if (!severityRank[value]) throw new Error('Invalid --fail-on severity (expected low, medium, or high)');
      options.failOn = value;
    } else if (arg === '-') {
      options.stdin = true;
    } else if (arg.startsWith('-')) {
      throw new Error(`Unknown option: ${arg}`);
    } else if (options.inputPath === null) {
      options.inputPath = arg;
    } else {
      throw new Error(`Unexpected argument: ${arg}`);
    }
  }
  return options;
}

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8');
}

try {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    process.stdout.write(`${usage}\n`);
  } else if (options.scanDir !== null) {
    if (options.stdin || options.inputPath !== null) {
      throw new Error('Cannot combine --scan with a change file or --stdin');
    }
    const { report } = await assessProduct(options.scanDir, {
      policiesDir: options.policiesDir,
      packs: options.packs,
      jurisdiction: options.jurisdiction,
      systemRole: options.systemRole,
      riskTier: options.riskTier
    });
    process.stdout.write(`${formatReport(report, options.format)}\n`);
    if (options.failOn && report.findings.some(f => severityRank[f.severity] >= severityRank[options.failOn])) {
      process.exitCode = 2;
    }
  } else {
    if (options.stdin && options.inputPath !== null) throw new Error('Cannot combine --stdin with a file path');
    const useStdin = options.stdin || (options.inputPath === null && !process.stdin.isTTY);
    if (!useStdin && options.inputPath === null) throw new Error('Usage: node src/cli.mjs [options] <change.json | ->');
    const raw = useStdin ? await readStdin() : await readFile(options.inputPath, 'utf8');
    if (useStdin && !options.stdin && !raw.trim()) {
      throw new Error('Usage: node src/cli.mjs [options] <change.json | ->');
    }
    const report = runPipeline(JSON.parse(raw), { policiesDir: options.policiesDir, packs: options.packs });
    process.stdout.write(`${formatReport(report, options.format)}\n`);
    if (options.failOn && report.findings.some(f => severityRank[f.severity] >= severityRank[options.failOn])) {
      process.exitCode = 2;
    }
  }
} catch (error) {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
}
