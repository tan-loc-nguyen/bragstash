import { dataPath } from './paths.mjs';
import { readJson, writeJsonAtomic } from './fsx.mjs';

const DAY_MS = 24 * 60 * 60 * 1000;
const key = (source, scope) => `${source}|${scope}`;

export const loadCursors = () => readJson(dataPath('state', 'cursors.json'), {});
export const saveCursors = (cursors) => writeJsonAtomic(dataPath('state', 'cursors.json'), cursors);

// Where to start fetching: the high watermark minus the overlap, or collectFrom when there is no cursor.
export function sinceFor(cursors, source, scope, collectFrom, overlapDays = 3) {
  const entry = cursors[key(source, scope)];
  if (!entry?.high_watermark) return collectFrom;
  return new Date(Date.parse(entry.high_watermark) - overlapDays * DAY_MS).toISOString();
}

// Returns a new cursors object. Compares instants, so offsets don't matter, and never moves backwards.
export function advance(cursors, source, scope, maxUpdatedAt) {
  if (!maxUpdatedAt) return cursors;
  const k = key(source, scope);
  const entry = cursors[k];
  const incoming = Date.parse(maxUpdatedAt);
  if (Number.isNaN(incoming)) return cursors;
  if (entry?.high_watermark && Date.parse(entry.high_watermark) >= incoming) return cursors;
  return {
    ...cursors,
    [k]: { backfill: { next_window_to: null }, ...entry, high_watermark: new Date(incoming).toISOString() },
  };
}
