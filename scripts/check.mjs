import { readdir, readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));

async function collectFiles(dir, ext) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...await collectFiles(full, ext));
    else if (entry.name.endsWith(ext)) files.push(full);
  }
  return files;
}

const mjsFiles = [
  ...await collectFiles(path.join(root, 'src'), '.mjs'),
  ...await collectFiles(path.join(root, 'test'), '.mjs'),
  ...await collectFiles(path.join(root, 'scripts'), '.mjs'),
  ...await collectFiles(path.join(root, '.agents'), '.mjs')
];

for (const file of mjsFiles) {
  execFileSync(process.execPath, ['--check', file], { stdio: 'inherit' });
}

const jsonFiles = [
  ...await collectFiles(path.join(root, 'schemas'), '.json'),
  ...await collectFiles(path.join(root, 'policies'), '.json'),
  ...await collectFiles(path.join(root, 'sources'), '.json'),
  ...await collectFiles(path.join(root, 'examples'), '.json'),
  ...await collectFiles(path.join(root, '.agents'), '.json'),
  path.join(root, 'package.json'),
  path.join(root, 'jsconfig.json')
];

for (const file of jsonFiles) {
  JSON.parse(await readFile(file, 'utf8'));
}

process.stdout.write(`Checked ${mjsFiles.length} JS modules and ${jsonFiles.length} JSON files.\n`);
