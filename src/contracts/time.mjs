/** Accept UTC timestamps with seconds and optional three-digit milliseconds. */
export function isUtcTimestamp(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/.test(value)) return false;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return false;
  return date.toISOString() === (value.includes('.') ? value : value.replace('Z', '.000Z'));
}
