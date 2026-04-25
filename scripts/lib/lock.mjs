import fs from 'node:fs/promises';
import { dirname } from 'node:path';
import { dataPath } from './paths.mjs';

export const STALE_MS = 2 * 60 * 60 * 1000;

export class LockedError extends Error {
  constructor(heldBy) {
    super('another collection run holds the lock');
    this.name = 'LockedError';
    this.heldBy = heldBy;
  }
}

const lockFile = () => dataPath('state', 'collect.lock');

async function readHeld(file) {
  try {
    const held = JSON.parse(await fs.readFile(file, 'utf8'));
    if (Number.isFinite(Date.parse(held.started))) return held;
  } catch { /* unreadable or half-written: fall through to mtime */ }
  try {
    const { mtimeMs } = await fs.stat(file);
    return { pid: null, started: new Date(mtimeMs).toISOString() };
  } catch {
    return null; // vanished meanwhile
  }
}

// runs end releases a lock taken by an earlier process (runs begin). With runId, the lock is
// removed only if it belongs to that run; without, unconditionally.
export async function release({ runId } = {}) {
  if (runId !== undefined) {
    const held = await readHeld(lockFile());
    if (!held || held.run_id !== runId) return false;
  }
  await fs.rm(lockFile(), { force: true });
  return true;
}

// Creates state/collect.lock with `wx`. A lock older than 2 hours is replaced.
export async function acquire({ now = Date.now(), runId } = {}) {
  const file = lockFile();
  await fs.mkdir(dirname(file), { recursive: true });
  const nowMs = +now;
  const started = new Date(nowMs).toISOString();
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await fs.writeFile(file, JSON.stringify({ pid: process.pid, started, ...(runId ? { run_id: runId } : {}) }) + '\n', { flag: 'wx' });
      return {
        async release() {
          const held = await readHeld(file);
          if (held && held.started === started) await release(); // not if a stale-replacer took it over
        },
      };
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
      const held = await readHeld(file);
      if (held === null) continue;
      if (nowMs - Date.parse(held.started) > STALE_MS) {
        await fs.rm(file, { force: true });
        continue;
      }
      throw new LockedError(held);
    }
  }
  throw new LockedError(await readHeld(file));
}
