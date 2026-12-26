import { readFile } from 'node:fs/promises';
import { runPipeline } from './engine/pipeline.mjs';

try {
  const path = process.argv[2];
  if (!path) throw new Error('Usage: node src/cli.mjs <change.json>');
  const input = JSON.parse(await readFile(path, 'utf8'));
  process.stdout.write(`${JSON.stringify(runPipeline(input), null, 2)}\n`);
} catch (error) {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
}
