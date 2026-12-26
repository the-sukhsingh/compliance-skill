import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const defaultCacheDir = fileURLToPath(new URL('../../.cache/sources', import.meta.url));

function collectOscalParts(parts = []) {
  const prose = [];
  for (const part of parts) {
    if (typeof part.prose === 'string' && part.prose.trim()) prose.push(part.prose.trim());
    if (Array.isArray(part.parts)) prose.push(...collectOscalParts(part.parts));
  }
  return prose;
}

function extractOscalControls(catalog) {
  const entries = [];
  function walkGroup(group) {
    for (const control of group.controls ?? []) walkControl(control);
    for (const sub of group.groups ?? []) walkGroup(sub);
  }
  function walkControl(control) {
    const id = control.props?.find(p => p.name === 'label')?.value || control.id;
    const text = collectOscalParts(control.parts).join(' ');
    entries.push({ id, title: control.title ?? id, text });
    for (const sub of control.controls ?? []) walkControl(sub);
  }
  for (const group of catalog.groups ?? []) walkGroup(group);
  for (const control of catalog.controls ?? []) walkControl(control);
  return entries;
}

function extractAsvsRequirements(requirements) {
  const entries = [];
  function walk(items, section) {
    for (const item of items ?? []) {
      if (item.Description) {
        const levels = ['L1', 'L2', 'L3'].filter(lvl => item[lvl]?.Required).join(',');
        entries.push({
          id: item.Shortcode ?? section,
          title: section || item.Name || item.Shortcode,
          text: `${item.Description}${levels ? ` [${levels}]` : ''}`
        });
      }
      if (Array.isArray(item.Items)) walk(item.Items, item.Name || section);
    }
  }
  walk(requirements, '');
  return entries;
}

function extractHtmlSnippets(rawText) {
  const cleaned = rawText
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '\n')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '\n')
    .replace(/<(?:p|div|li|h[1-6]|tr|br)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&');
  return cleaned
    .split(/\r?\n/)
    .map(line => line.replace(/\s+/g, ' ').trim())
    .filter(line => line.length >= 25)
    .map((text, index) => ({ id: `section-${index + 1}`, title: text.slice(0, 72), text }));
}

/** Search controls, requirements, or text sections inside a cached source snapshot. */
export async function searchSourceControls({
  sourceId,
  query = '',
  limit = 10,
  cacheDir = defaultCacheDir
}) {
  if (typeof sourceId !== 'string' || !/^[a-z0-9-]+$/.test(sourceId)) {
    throw new TypeError('Invalid sourceId');
  }
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
    throw new TypeError('limit must be an integer between 1 and 50');
  }
  const folder = path.join(cacheDir, sourceId);
  let state;
  try {
    state = JSON.parse(await readFile(path.join(folder, 'state.json'), 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') {
      return { sourceId, cached: false, matches: [], hint: 'Run npm run sources:refresh to cache source snapshots.' };
    }
    throw error;
  }

  const raw = await readFile(path.join(folder, `${state.hash}.snapshot`));
  if (raw.subarray(0, 5).toString('ascii') === '%PDF-') {
    return {
      sourceId,
      cached: true,
      format: 'pdf',
      checkedAt: state.checkedAt,
      matches: [],
      hint: 'Cached source is a binary PDF; inspect the source URL or cached snapshot file directly.'
    };
  }

  const text = raw.toString('utf8');
  let entries;
  let format = 'html';
  try {
    const json = JSON.parse(text);
    if (json.catalog) {
      format = 'oscal-json';
      entries = extractOscalControls(json.catalog);
    } else if (Array.isArray(json.Requirements)) {
      format = 'owasp-asvs-json';
      entries = extractAsvsRequirements(json.Requirements);
    } else {
      format = 'json';
      entries = [{ id: sourceId, title: sourceId, text: JSON.stringify(json).slice(0, 4000) }];
    }
  } catch {
    entries = extractHtmlSnippets(text);
  }

  const needle = query.trim().toLowerCase();
  const matches = (needle
    ? entries.filter(e =>
        e.id.toLowerCase().includes(needle)
        || e.title.toLowerCase().includes(needle)
        || e.text.toLowerCase().includes(needle))
    : entries).slice(0, limit);

  return {
    sourceId,
    cached: true,
    format,
    checkedAt: state.checkedAt,
    totalControls: entries.length,
    matches
  };
}
