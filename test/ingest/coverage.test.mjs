import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ingestBatch } from '../../scripts/lib/ingest-core.mjs';
import { makeHome, record, batch, writeBatch, cleanScan } from './helpers.mjs';

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..', '..');
const saved = process.env.BRAGSTASH_HOME;
let home;
let n = 0;

// helpers.mjs profile: collect_from 2025-01-01.
const win = (from, to) => ({ from: `${from}T00:00:00Z`, to: `${to}T00:00:00Z` });
const W1 = win('2025-01-01', '2025-04-01');
const W2 = win('2025-04-01', '2025-07-01');
const W3 = win('2025-07-01', '2025-10-01');

const send = (records, over) => writeBatch(home, `b${n++}.json`, batch(records, over)).then((f) => ingestBatch(f, { scan: cleanScan }));
const rec = (i, updated) => record({ n: i, updated_at: `${updated}T00:00:00Z` });
const entry = async () => JSON.parse(await fs.readFile(join(home, 'state', 'cursors.json'), 'utf8'))['github|northwind/api'];

beforeEach(async () => {
  home = await makeHome();
  process.env.BRAGSTASH_HOME = home;
});
afterEach(() => {
  if (saved === undefined) delete process.env.BRAGSTASH_HOME;
  else process.env.BRAGSTASH_HOME = saved;
});

describe('coverage-contiguous cursor', () => {
  it('W1 then contiguous W2, both complete: covered_to = W2.to', async () => {
    await send([rec(1, '2025-02-10')], { window: W1 });
    const s = await send([rec(2, '2025-05-10')], { window: W2 });
    expect(s.cursor).toMatchObject({ advanced: true, covered_to: '2025-07-01T00:00:00.000Z' });
    expect((await entry()).covered_to).toBe('2025-07-01T00:00:00.000Z');
  });

  it('W1 complete:false then W2 complete:true: nothing advances, gap:true', async () => {
    await send([rec(1, '2025-02-10')], { window: W1, complete: false });
    const s = await send([rec(2, '2025-05-10')], { window: W2 });
    expect(s.cursor).toMatchObject({ advanced: false, gap: true, covered_to: null });
    await expect(fs.access(join(home, 'state', 'cursors.json'))).rejects.toThrow();
  });

  it('W1 complete, W3 complete skipping W2: W3 advances nothing', async () => {
    await send([rec(1, '2025-02-10')], { window: W1 });
    const before = await entry();
    const s = await send([rec(3, '2025-08-10')], { window: W3 });
    expect(s.cursor).toMatchObject({ advanced: false, gap: true, covered_to: '2025-04-01T00:00:00.000Z' });
    expect(await entry()).toEqual(before);
  });

  it('an overlapping window is contiguous', async () => {
    await send([rec(1, '2025-02-10')], { window: W1 });
    const s = await send([rec(2, '2025-04-02')], { window: win('2025-03-29', '2025-07-01') });
    expect(s.cursor.covered_to).toBe('2025-07-01T00:00:00.000Z');
  });

  it('covered_to never moves backwards', async () => {
    await send([rec(1, '2025-02-10')], { window: win('2025-01-01', '2025-07-01') });
    await send([rec(2, '2025-02-11')], { window: W1 });
    expect((await entry()).covered_to).toBe('2025-07-01T00:00:00.000Z');
  });

  it('a zero-record complete contiguous window advances covered_to', async () => {
    const s = await send([], { window: W1 });
    expect(s.cursor).toMatchObject({ advanced: true, covered_to: '2025-04-01T00:00:00.000Z' });
    expect((await entry()).covered_to).toBe('2025-04-01T00:00:00.000Z');
    const s2 = await send([], { window: W2 });
    expect(s2.cursor.covered_to).toBe('2025-07-01T00:00:00.000Z');
  });

  it('the rejected-record cap holds for covered_to and high_watermark', async () => {
    const good = rec(1, '2025-03-20');
    const bad = record({ n: 2, updated_at: '2025-02-05T00:00:00Z', dimensions: ['nope'] });
    const s = await send([good, bad], { window: W1 });
    expect(s.cursor).toMatchObject({ advanced: true, high_watermark: '2025-02-04T23:59:59.999Z', covered_to: '2025-02-04T23:59:59.999Z' });
  });

  it('a rejected record with no parseable updated_at advances nothing', async () => {
    const s = await send([rec(1, '2025-03-20'), record({ n: 2, updated_at: 'yesterday' })], { window: W1 });
    expect(s.cursor.advanced).toBe(false);
    expect(s.cursor.gap).toBeUndefined();
  });

  it('cursor.mjs since includes covered_to (null, then the covered end)', async () => {
    const since = () => JSON.parse(spawnSync(process.execPath, [join(root, 'scripts', 'cursor.mjs'), 'since', 'github', 'northwind/api'], { encoding: 'utf8', env: { ...process.env, BRAGSTASH_HOME: home } }).stdout);
    expect(since()).toMatchObject({ since: '2025-01-01T00:00:00Z', covered_to: null });
    await send([rec(1, '2025-02-10')], { window: W1 });
    expect(since()).toMatchObject({ since: '2025-02-07T00:00:00.000Z', covered_to: '2025-04-01T00:00:00.000Z' });
  });

  it('legacy entry (high_watermark, no covered_to) treats covered_to as high_watermark', async () => {
    await fs.mkdir(join(home, 'state'), { recursive: true });
    await fs.writeFile(join(home, 'state', 'cursors.json'), JSON.stringify({ 'github|northwind/api': { high_watermark: '2025-04-01T00:00:00.000Z', backfill: { next_window_to: null } } }));
    const s = await send([rec(2, '2025-05-10')], { window: W2 });
    expect(s.cursor).toMatchObject({ advanced: true, covered_to: '2025-07-01T00:00:00.000Z' });
    const since = JSON.parse(spawnSync(process.execPath, [join(root, 'scripts', 'cursor.mjs'), 'since', 'github', 'northwind/api'], { encoding: 'utf8', env: { ...process.env, BRAGSTASH_HOME: home } }).stdout);
    expect(since.covered_to).toBe('2025-07-01T00:00:00.000Z');
  });

  it('legacy entry still refuses a real gap', async () => {
    await fs.mkdir(join(home, 'state'), { recursive: true });
    await fs.writeFile(join(home, 'state', 'cursors.json'), JSON.stringify({ 'github|northwind/api': { high_watermark: '2025-04-01T00:00:00.000Z', backfill: { next_window_to: null } } }));
    const s = await send([rec(3, '2025-08-10')], { window: W3 });
    expect(s.cursor).toMatchObject({ advanced: false, gap: true });
  });
});

// Moving collect_from earlier after a first collection: the older range is fetched newest window first.
describe('the older range when collect_from moves earlier', () => {
  const since = () => JSON.parse(spawnSync(process.execPath, [join(root, 'scripts', 'cursor.mjs'), 'since', 'github', 'northwind/api'], { encoding: 'utf8', env: { ...process.env, BRAGSTASH_HOME: home } }).stdout);
  const setCollectFrom = async (day) => {
    const p = join(home, 'profile.yml');
    await fs.writeFile(p, (await fs.readFile(p, 'utf8')).replace(/collect_from: \S+/, `collect_from: ${day}`));
  };
  // First collection from 2025-04-01, then the user widens to 2025-01-01.
  const startAtApril = async () => {
    await setCollectFrom('2025-04-01');
    await send([rec(2, '2025-05-10')], { window: W2 });
    await setCollectFrom('2025-01-01');
  };

  it('the first window records where coverage starts', async () => {
    await send([rec(1, '2025-02-10')], { window: W1 });
    expect((await entry()).covered_from).toBe('2025-01-01T00:00:00.000Z');
    expect(since()).toMatchObject({ covered_from: '2025-01-01T00:00:00.000Z', older: null });
  });

  it('since reports the unfetched older range once collect_from is earlier than coverage', async () => {
    await startAtApril();
    expect(since()).toMatchObject({ covered_from: '2025-04-01T00:00:00.000Z', older: { from: '2025-01-01T00:00:00Z', to: '2025-04-01T00:00:00.000Z' } });
  });

  it('a complete older window that reaches coverage moves covered_from back, and nothing else', async () => {
    await startAtApril();
    const before = await entry();
    const s = await send([rec(1, '2025-02-10')], { window: W1 });
    expect(s.cursor).toMatchObject({ advanced: true, older: true, covered_from: '2025-01-01T00:00:00.000Z', covered_to: before.covered_to, high_watermark: before.high_watermark });
    expect(await entry()).toMatchObject({ covered_from: '2025-01-01T00:00:00.000Z', covered_to: before.covered_to, high_watermark: before.high_watermark });
    expect(since().older).toBeNull();
  });

  it('newest window first: each window extends coverage, so an interrupted walk resumes', async () => {
    await startAtApril();
    await send([rec(1, '2025-03-01')], { window: win('2025-02-15', '2025-04-01') });
    expect((await entry()).covered_from).toBe('2025-02-15T00:00:00.000Z');
    expect(since().older).toMatchObject({ from: '2025-01-01T00:00:00Z', to: '2025-02-15T00:00:00.000Z' });
    await send([rec(3, '2025-01-20')], { window: win('2025-01-01', '2025-02-15') });
    expect((await entry()).covered_from).toBe('2025-01-01T00:00:00.000Z');
  });

  it('an older window that does not reach coverage saves its records but extends nothing', async () => {
    await startAtApril();
    const s = await send([rec(1, '2025-01-20')], { window: win('2025-01-01', '2025-02-15') });
    expect(s).toMatchObject({ new: 1 });
    expect(s.cursor).toMatchObject({ advanced: false, gap: true, older: true, covered_from: '2025-04-01T00:00:00.000Z' });
  });

  it('a truncated or partly rejected older window extends nothing', async () => {
    await startAtApril();
    expect((await send([rec(1, '2025-02-10')], { window: W1, complete: false })).cursor).toMatchObject({ advanced: false, covered_from: '2025-04-01T00:00:00.000Z' });
    const bad = { ...rec(4, '2025-03-01'), lines: 10 };
    const s = await send([rec(1, '2025-02-10'), bad], { window: W1 });
    expect(s.rejected).toHaveLength(1);
    expect(s.cursor).toMatchObject({ advanced: false, covered_from: '2025-04-01T00:00:00.000Z' });
  });

  it('an old item updated recently never moves the forward cursor', async () => {
    await startAtApril();
    const before = await entry();
    await send([rec(1, '2025-09-30')], { window: W1 }); // created in the older range, edited much later
    expect((await entry()).high_watermark).toBe(before.high_watermark);
  });

  it('a cursor from before covered_from existed offers no older range', async () => {
    await fs.mkdir(join(home, 'state'), { recursive: true });
    await fs.writeFile(join(home, 'state', 'cursors.json'), JSON.stringify({ 'github|northwind/api': { high_watermark: '2025-04-01T00:00:00.000Z', covered_to: '2025-04-01T00:00:00.000Z', backfill: { next_window_to: null } } }));
    expect(since()).toMatchObject({ covered_from: null, older: null });
  });
});

describe('cursor.mjs default-from', () => {
  const run = (...args) => spawnSync(process.execPath, [join(root, 'scripts', 'cursor.mjs'), 'default-from', ...args], { encoding: 'utf8' });
  it('prints the date six months before today', () => {
    const r = run();
    expect(r.status).toBe(0);
    const { collect_from } = JSON.parse(r.stdout);
    expect(collect_from).toMatch(/^\d{4}-\d\d-\d\d$/);
    const days = (Date.now() - Date.parse(`${collect_from}T12:00:00`)) / 86400000;
    expect(days).toBeGreaterThan(178);
    expect(days).toBeLessThan(186);
  });
  it('takes no arguments', () => expect(run('extra').status).toBe(2));
});
