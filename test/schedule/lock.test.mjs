import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import { acquire, LockedError } from '../../scripts/lib/lock.mjs';
import { tmpHome, cleanup } from './helpers.mjs';

let home;
beforeEach(async () => { home = await tmpHome(); });
afterEach(() => cleanup(home));
const lockFile = () => path.join(home, 'state', 'collect.lock');

describe('lock', () => {
  it('a second acquire throws LockedError', async () => {
    const first = await acquire();
    await expect(acquire()).rejects.toBeInstanceOf(LockedError);
    await first.release();
  });
  it('holds pid and started', async () => {
    const h = await acquire();
    const held = JSON.parse(await fs.readFile(lockFile(), 'utf8'));
    expect(held.pid).toBe(process.pid);
    expect(Number.isFinite(Date.parse(held.started))).toBe(true);
    await h.release();
  });
  it('replaces a lock file dated 3 hours ago', async () => {
    await fs.mkdir(path.dirname(lockFile()), { recursive: true });
    const old = new Date(Date.now() - 3 * 3600e3).toISOString();
    await fs.writeFile(lockFile(), JSON.stringify({ pid: 1, started: old }));
    const h = await acquire();
    const held = JSON.parse(await fs.readFile(lockFile(), 'utf8'));
    expect(held.pid).toBe(process.pid);
    await h.release();
  });
  it('does not replace a 1 hour old lock', async () => {
    await fs.mkdir(path.dirname(lockFile()), { recursive: true });
    const recent = new Date(Date.now() - 3600e3).toISOString();
    await fs.writeFile(lockFile(), JSON.stringify({ pid: 1, started: recent }));
    await expect(acquire()).rejects.toMatchObject({ heldBy: { pid: 1 } });
  });
  it('release removes the file', async () => {
    const h = await acquire();
    await h.release();
    await expect(fs.access(lockFile())).rejects.toThrow();
    const again = await acquire();
    await again.release();
  });
});
