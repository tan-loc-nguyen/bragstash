import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import { join } from 'node:path';
import { ingestBatch } from '../../scripts/lib/ingest-core.mjs';
import { withCursorLock } from '../../scripts/lib/cursors.mjs';
import { makeHome, record, batch, writeBatch, cleanScan } from '../ingest/helpers.mjs';

const saved = process.env.BRAGSTASH_HOME;
let home;
beforeEach(async () => {
  home = await makeHome();
  process.env.BRAGSTASH_HOME = home;
});
afterEach(() => {
  if (saved === undefined) delete process.env.BRAGSTASH_HOME;
  else process.env.BRAGSTASH_HOME = saved;
});

describe('F7 cursors.json under parallel collectors', () => {
  it('5 concurrent ingests of different sources all keep their covered_to', async () => {
    const sources = ['github', 'jira', 'slack', 'notion', 'linear'];
    const files = await Promise.all(sources.map((source, i) => writeBatch(home, `${source}.json`, batch(
      [record({ n: i + 1, id: `${source}:x#${i + 1}`, source })],
      { source, scope: `scope-${source}`, window: { from: '2025-01-01T00:00:00Z', to: `2026-0${i + 2}-01T00:00:00Z` } },
    ))));
    const summaries = await Promise.all(files.map((f) => ingestBatch(f, { scan: cleanScan })));
    for (const s of summaries) expect(s.cursor.advanced).toBe(true);
    const cursors = JSON.parse(await fs.readFile(join(home, 'state', 'cursors.json'), 'utf8'));
    expect(Object.keys(cursors).sort()).toEqual(sources.map((s) => `${s}|scope-${s}`).sort());
    sources.forEach((s, i) => expect(cursors[`${s}|scope-${s}`].covered_to).toBe(`2026-0${i + 2}-01T00:00:00.000Z`));
    await expect(fs.access(join(home, 'state', 'cursors.lock'))).rejects.toThrow(); // released
  });

  it('a stale lock (older than 30 s) is taken over', async () => {
    await fs.mkdir(join(home, 'state'), { recursive: true });
    const lock = join(home, 'state', 'cursors.lock');
    await fs.writeFile(lock, '{}');
    const old = new Date(Date.now() - 60_000);
    await fs.utimes(lock, old, old);
    expect(await withCursorLock(async () => 'ran')).toBe('ran');
  });

  it('the lock is released when the work throws', async () => {
    await expect(withCursorLock(async () => { throw new Error('boom'); })).rejects.toThrow('boom');
    await expect(fs.access(join(home, 'state', 'cursors.lock'))).rejects.toThrow();
  });

  it('a held fresh lock makes the second caller wait, not overlap', async () => {
    const order = [];
    const a = withCursorLock(async () => { order.push('a1'); await new Promise((r) => setTimeout(r, 80)); order.push('a2'); });
    const b = withCursorLock(async () => { order.push('b1'); await new Promise((r) => setTimeout(r, 10)); order.push('b2'); });
    await Promise.all([a, b]);
    const joined = order.join(',');
    expect(['a1,a2,b1,b2', 'b1,b2,a1,a2']).toContain(joined);
  });
});
