import { dataPath } from './paths.mjs';
import { readJson, writeJsonAtomic } from './fsx.mjs';

const DAY_MS = 24 * 60 * 60 * 1000;
const key = (source, scope) => `${source}|${scope}`;

export const loadCursors = () => readJson(dataPath('state', 'cursors.json'), {});
export const saveCursors = (cursors) => writeJsonAtomic(dataPath('state', 'cursors.json'), cursors);

// Where to start fetching: the high watermark minus the overlap, or collectFrom (as a full ISO timestamp,
// never a bare date) when there is no cursor.
export function sinceFor(cursors, source, scope, collectFrom, overlapDays = 3) {
  const entry = cursors[key(source, scope)];
  if (!entry?.high_watermark) return `${String(collectFrom).slice(0, 10)}T00:00:00Z`;
  return new Date(Date.parse(entry.high_watermark) - overlapDays * DAY_MS).toISOString();
}

const toMs = (v) => (v instanceof Date ? v.getTime() : Date.parse(v));

// A window may advance coverage only if it starts at or before the end of what is already covered.
// With coverage that is an instant comparison. Without any, the first window is compared by calendar day:
// its own calendar date (in whatever offset it is written) must not be after collect_from (YYYY-MM-DD).
export function isContiguous(entry, windowFrom, collectFrom) {
  const covered = entry?.covered_to ?? entry?.high_watermark;
  if (covered) {
    const start = toMs(covered);
    return !Number.isNaN(start) && Date.parse(windowFrom) <= start;
  }
  const day = String(windowFrom).slice(0, 10);
  return /^\d{4}-\d\d-\d\d$/.test(day) && /^\d{4}-\d\d-\d\d/.test(String(collectFrom)) && day <= String(collectFrom).slice(0, 10);
}

// Returns a new cursors object with covered_to moved forward, never backwards.
export function advanceCovered(cursors, source, scope, coveredTo) {
  const k = key(source, scope);
  const entry = cursors[k];
  const incoming = Date.parse(coveredTo);
  if (Number.isNaN(incoming)) return cursors;
  if (entry?.covered_to && Date.parse(entry.covered_to) >= incoming) return cursors;
  return { ...cursors, [k]: { backfill: { next_window_to: null }, ...entry, covered_to: new Date(incoming).toISOString() } };
}

// Legacy entries (high_watermark, no covered_to) count as covered up to their high_watermark.
export const coveredFor = (cursors, source, scope) => {
  const e = cursors[key(source, scope)];
  return e?.covered_to ?? e?.high_watermark ?? null;
};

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
