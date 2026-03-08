import { createHash } from 'node:crypto';

export function makeId(source, nativeId) {
  if (!source || !nativeId) throw new Error('makeId needs a source and a native id');
  return `${source}:${nativeId}`;
}

export function manualId(date, slug) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error(`manualId date must be YYYY-MM-DD, got "${date}"`);
  const s = String(slug).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  if (!s) throw new Error('manualId needs a slug with at least one letter or digit');
  return `manual:${date}-${s}`;
}

export function fileNameForId(id) {
  return createHash('sha256').update(id).digest('hex').slice(0, 24) + '.json';
}

// Relative to dataRoot(), always with forward slashes.
export function evidenceFile(record) {
  return `evidence/${record.source}/${fileNameForId(record.id)}`;
}
