import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import { join } from 'node:path';
import { ingestBatch } from '../../scripts/lib/ingest-core.mjs';
import { sinceFor } from '../../scripts/lib/cursors.mjs';
import { makeHome, record, batch, writeBatch, cleanScan } from '../ingest/helpers.mjs';

const saved = process.env.BRAGSTASH_HOME;
let home;
const NOW = new Date('2025-11-30T12:00:00Z');
const run = (name, b, now = NOW) => writeBatch(home, name, b).then((f) => ingestBatch(f, { scan: cleanScan, now: () => now }));
const cursors = async () => JSON.parse(await fs.readFile(join(home, 'state', 'cursors.json'), 'utf8'))['github|northwind/api'];

beforeEach(async () => {
  home = await makeHome();
  process.env.BRAGSTASH_HOME = home;
});
afterEach(() => {
  if (saved === undefined) delete process.env.BRAGSTASH_HOME;
  else process.env.BRAGSTASH_HOME = saved;
});

describe('F2 covered_to is capped at the real clock', () => {
  it('a window ending a little after now is capped at now', async () => {
    const s = await run('a.json', batch([record()], { window: { from: '2025-01-01T00:00:00Z', to: '2025-11-30T12:03:00Z' } }));
    expect(s.cursor.advanced).toBe(true);
    expect(s.cursor.covered_to).toBe('2025-11-30T12:00:00.000Z');
    expect(s.cursor.future_window).toBeUndefined();
  });
  it('a window more than 5 minutes in the future does not advance and says so', async () => {
    const s = await run('a.json', batch([record()], { window: { from: '2025-01-01T00:00:00Z', to: '2025-11-30T12:06:00Z' } }));
    expect(s.cursor.advanced).toBe(false);
    expect(s.cursor.future_window).toBe(true);
    expect(s.cursor.covered_to).toBeNull();
    expect(s.new).toBe(1); // the evidence itself is still saved
  });
  it('a window far in the future (a guessed date) does not advance', async () => {
    const s = await run('a.json', batch([record()], { window: { from: '2025-01-01T00:00:00Z', to: '2025-12-31T00:00:00Z' } }));
    expect(s.cursor).toMatchObject({ advanced: false, future_window: true, covered_to: null });
  });
});

describe('F3 first window is compared at day granularity', () => {
  it('same calendar day as collect_from in another offset is contiguous', async () => {
    const s = await run('a.json', batch([record()], { window: { from: '2025-01-01T09:00:00+07:00', to: '2025-06-01T00:00:00Z' } }));
    expect(s.cursor.gap).toBeUndefined();
    expect(s.cursor.advanced).toBe(true);
  });
  it('a first window starting on a later day is still a gap', async () => {
    const s = await run('a.json', batch([record()], { window: { from: '2025-01-02T00:00:00Z', to: '2025-06-01T00:00:00Z' } }));
    expect(s.cursor).toMatchObject({ advanced: false, gap: true });
  });
  it('once covered, contiguity is still compared as instants', async () => {
    await run('a.json', batch([record()], { window: { from: '2025-01-01T00:00:00Z', to: '2025-06-01T00:00:00Z' } }));
    const s = await run('b.json', batch([record({ n: 2 })], { window: { from: '2025-06-01T07:00:00+07:00', to: '2025-07-01T00:00:00Z' } }));
    expect(s.cursor.advanced).toBe(true);
    expect((await cursors()).covered_to).toBe('2025-07-01T00:00:00.000Z');
  });
  it('since returns full ISO when there is no cursor', () => {
    expect(sinceFor({}, 'github', 'x', '2025-01-01')).toBe('2025-01-01T00:00:00Z');
  });
});

describe('F10 manual and past-review batches never touch cursors', () => {
  const manualRec = (n, kind = 'manual') => record({ n, id: `manual:2025-10-0${n}-note`, source: 'manual', scope: 'log', kind, role: 'author', url: '', connector: 'manual' });
  it('source manual: no gap, no cursor entry, applicable false', async () => {
    const s = await run('m.json', batch([manualRec(1)], { source: 'manual', scope: 'log', connector: 'manual', window: { from: '2025-09-30T00:00:00Z', to: '2025-09-30T23:59:59Z' } }));
    expect(s.cursor).toEqual({ advanced: false, applicable: false });
    expect(s.new).toBe(1);
    await expect(fs.access(join(home, 'state', 'cursors.json'))).rejects.toThrow();
  });
  it('a past-review batch is not applicable either', async () => {
    const s = await run('p.json', batch([manualRec(2, 'past-review')], { source: 'manual', scope: 'past-review', connector: 'manual', window: { from: '2024-01-01T00:00:00Z', to: '2024-01-02T00:00:00Z' } }));
    expect(s.cursor).toEqual({ advanced: false, applicable: false });
  });
  it('a github batch of kind past-review is also not applicable', async () => {
    const s = await run('p.json', batch([record({ n: 3, kind: 'past-review', role: 'recipient', url: '' })], { window: { from: '2025-05-01T00:00:00Z', to: '2025-06-01T00:00:00Z' } }));
    expect(s.cursor).toEqual({ advanced: false, applicable: false });
  });
});
