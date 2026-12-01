import fs from 'node:fs/promises';
import { dataPath } from './paths.mjs';
import { readJson, writeJsonAtomic } from './fsx.mjs';

const DAY_MS = 24 * 60 * 60 * 1000;
const key = (source, scope) => `${source}|${scope}`;

export const loadCursors = () => readJson(dataPath('state', 'cursors.json'), {});
export const saveCursors = (cursors) => writeJsonAtomic(dataPath('state', 'cursors.json'), cursors);

const LOCK_STALE_MS = 30 * 1000;
const LOCK_WAIT_MS = 5 * 1000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Short exclusive lock around a read-modify-write of cursors.json, so parallel collectors (one per source)
// cannot overwrite each other's keys. state/cursors.lock is created with `wx`, retried with backoff for about
// 5 s, and taken over when older than 30 s (a crashed holder). Run the load, the decision and the save inside `fn`.
export async function withCursorLock(fn) {
  const file = dataPath('state', 'cursors.lock');
  await fs.mkdir(dataPath('state'), { recursive: true });
  const deadline = Date.now() + LOCK_WAIT_MS;
  for (let attempt = 0; ; attempt++) {
    try {
      await fs.writeFile(file, JSON.stringify({ pid: process.pid, started: new Date().toISOString() }) + '\n', { flag: 'wx' });
      break;
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
      try {
        const { mtimeMs } = await fs.stat(file);
        if (Date.now() - mtimeMs > LOCK_STALE_MS) {
          await fs.rm(file, { force: true });
          continue;
        }
      } catch (statErr) {
        if (statErr.code === 'ENOENT') continue; // released meanwhile
        throw statErr;
      }
      if (Date.now() > deadline) throw new Error('could not lock state/cursors.lock (held for over 5 s)');
      await sleep(Math.min(20 + attempt * 10, 100) + Math.floor(Math.random() * 20));
    }
  }
  try {
    return await fn();
  } finally {
    await fs.rm(file, { force: true });
  }
}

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

// covered_from: where the contiguous covered range starts. It only moves back, when an older window reaches it.
export function extendFrom(cursors, source, scope, from) {
  const k = key(source, scope);
  const entry = cursors[k];
  const incoming = Date.parse(from);
  if (Number.isNaN(incoming)) return cursors;
  if (entry?.covered_from && Date.parse(entry.covered_from) <= incoming) return cursors;
  return { ...cursors, [k]: { backfill: { next_window_to: null }, ...entry, covered_from: new Date(incoming).toISOString() } };
}

export const coveredFromFor = (cursors, source, scope) => cursors[key(source, scope)]?.covered_from ?? null;

// A window that starts before covered_from fetches older history (collect_from was moved earlier).
export const isOlderWindow = (entry, windowFrom) => Boolean(entry?.covered_from) && Date.parse(windowFrom) < Date.parse(entry.covered_from);

// The range between collect_from and the start of coverage that was never fetched, or null. Entries written before
// covered_from existed have none, so they offer no older range.
export function olderRangeFor(cursors, source, scope, collectFrom) {
  const coveredFrom = coveredFromFor(cursors, source, scope);
  if (!coveredFrom) return null;
  const from = `${String(collectFrom).slice(0, 10)}T00:00:00Z`;
  return Date.parse(from) < Date.parse(coveredFrom) ? { from, to: coveredFrom } : null;
}

// The default collect_from: six calendar months before `day` (YYYY-MM-DD), clamped to the end of a shorter month.
export function sixMonthsBefore(day) {
  const [y, m, d] = String(day).split('-').map(Number);
  const year = m > 6 ? y : y - 1;
  const month = m > 6 ? m - 6 : m + 6;
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const pad = (n) => String(n).padStart(2, '0');
  return `${year}-${pad(month)}-${pad(Math.min(d, last))}`;
}
