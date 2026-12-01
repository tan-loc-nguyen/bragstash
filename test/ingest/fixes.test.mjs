import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ingestBatch } from '../../scripts/lib/ingest-core.mjs';
import { readRecord } from '../../scripts/lib/evidence-read.mjs';
import { makeHome, record, batch, writeBatch, cleanScan } from './helpers.mjs';

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..', '..');
const saved = process.env.BRAGSTASH_HOME;
let home;

const secretScan = async (text) => ({
  redacted: text.replaceAll('SECRET', '[REDACTED:test-rule]'),
  findings: text.includes('SECRET') ? [{ rule: 'test-rule', start: 0, end: 6 }] : [],
  unredactable: false,
});
const hardScan = async (text) => ({ redacted: text, findings: [], unredactable: text.includes('HARDSECRET') });

async function allFiles(dir) {
  const out = [];
  for (const e of await fs.readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...(await allFiles(p)));
    else out.push(p);
  }
  return out;
}
const updatesBatch = (updates) => ({ op: 'updates', source: 'github', scope: 's', connector: 'c', agent: 'claude-code', complete: true,
  window: { from: '2025-10-01T00:00:00Z', to: '2025-11-30T00:00:00Z' }, updates });

beforeEach(async () => {
  home = await makeHome();
  process.env.BRAGSTASH_HOME = home;
});
afterEach(() => {
  if (saved === undefined) delete process.env.BRAGSTASH_HOME;
  else process.env.BRAGSTASH_HOME = saved;
});

describe('updates are scanned', () => {
  it('redacts a secret in update impact and counts it', async () => {
    const r = record({ n: 1 });
    await ingestBatch(await writeBatch(home, 'a.json', batch([r])), { scan: cleanScan });
    const s = await ingestBatch(await writeBatch(home, 'u.json', updatesBatch([{ id: r.id, origin: 'manual', dimensions_add: [], impact: 'Rotated SECRET' }])), { scan: secretScan });
    expect(s.redactions).toBe(1);
    const stored = await readRecord(r.id);
    expect(stored.impact).toBe('Rotated [REDACTED:test-rule]');
    expect(stored.redactions).toBe(1);
  });

  it('an unredactable update impact is not applied and is reported quarantined', async () => {
    const r = record({ n: 1 });
    await ingestBatch(await writeBatch(home, 'a.json', batch([r])), { scan: cleanScan });
    const s = await ingestBatch(await writeBatch(home, 'u.json', updatesBatch([{ id: r.id, origin: 'manual', dimensions_add: ['collaboration'], impact: 'HARDSECRET' }])), { scan: hardScan });
    expect(s.quarantined).toEqual([r.id]);
    expect(s.updated).toBe(0);
    const stored = await readRecord(r.id);
    expect(stored.impact).toBe('');
    expect(stored.dimensions).toEqual([]);
    for (const f of await allFiles(home)) expect(await fs.readFile(f, 'utf8')).not.toContain('HARDSECRET');
  });
});

describe('no raw content persisted', () => {
  it('no file holds the secret or rejected body, the original batch is gone, quarantine is metadata only', async () => {
    const recs = [
      record({ n: 1, summary: 'Has HARDSECRET inside.', title: 'Visible title' }),
      record({ n: 2, summary: 'Rotated SECRET here.' }),
      record({ n: 3, body: 'RAWBODYTEXT' }),
    ];
    const scan = async (t) => { const a = await secretScan(t); const b = await hardScan(t); return { ...a, unredactable: b.unredactable }; };
    const file = await writeBatch(home, 'github-x.json', batch(recs));
    const s = await ingestBatch(file, { scan, now: () => new Date('2025-12-01T10:20:30.000Z') });
    expect(s.quarantined).toHaveLength(1);
    expect(s.rejected).toHaveLength(1);
    await expect(fs.access(file)).rejects.toThrow();
    const files = await allFiles(home);
    for (const f of files) {
      const text = await fs.readFile(f, 'utf8');
      expect(text, f).not.toContain('SECRET'.replace('SECRET', 'HARDSECRET'));
      expect(text, f).not.toContain('RAWBODYTEXT');
      expect(text.replace(/\[REDACTED:test-rule\]/g, ''), f).not.toContain('Rotated SECRET');
    }
    const q = JSON.parse(await fs.readFile(join(home, 'inbox', 'quarantine', (await fs.readdir(join(home, 'inbox', 'quarantine')))[0]), 'utf8'));
    expect(Object.keys(q).sort()).toEqual(['id', 'quarantined_at', 'reason', 'rules', 'scope', 'source', 'url']);
    expect(q.id).toBe(recs[0].id);
    const done = await fs.readdir(join(home, 'inbox', 'done'));
    expect(done[0]).toContain('2025-12-01T10');
    expect(JSON.parse(await fs.readFile(join(home, 'inbox', 'done', done[0]), 'utf8')).quarantined).toEqual([recs[0].id]);
  });

  it('other string fields are still redacted and stored', async () => {
    const r = record({ n: 1, employer: 'SECRET-corp', summary: 'Rotated SECRET here.' });
    await ingestBatch(await writeBatch(home, 'a.json', batch([r])), { scan: secretScan });
    const stored = await readRecord(r.id);
    expect(stored.employer).toBe('[REDACTED:test-rule]-corp');
    expect(stored.summary).toBe('Rotated [REDACTED:test-rule] here.');
  });

  it.each(['url', 'scope', 'id'])('a hit in %s quarantines the record instead of redacting it', async (field) => {
    const base = record({ n: 1 });
    const bad = { ...base, [field]: field !== 'id' ? `${base[field]}/SECRET` : 'github:northwind/api#SECRET' };
    const s = await ingestBatch(await writeBatch(home, 'a.json', batch([bad])), { scan: secretScan });
    expect(s.quarantined).toEqual([field === 'id' ? '[REDACTED:test-rule]' : bad.id]);
    expect(JSON.stringify(s)).not.toContain('SECRET');
    expect(s.new).toBe(0);
    expect(await allFiles(join(home, 'evidence')).catch(() => [])).toEqual([]);
    const names = await fs.readdir(join(home, 'inbox', 'quarantine'));
    const q = JSON.parse(await fs.readFile(join(home, 'inbox', 'quarantine', names[0]), 'utf8'));
    expect(q.reason).toBe('secret in identity field');
    expect(q[field]).toBe('[REDACTED:test-rule]');
    for (const f of await allFiles(home)) {
      expect(await fs.readFile(f, 'utf8'), f).not.toContain('SECRET');
    }
  });
});

describe('the summary is scanned before output', () => {
  it('no secret from a rejected record reaches stdout or any file', async () => {
    const badId = { ...record({ n: 1 }), id: 'github:x#SECRET', summary: '' };
    const badLocked = record({ n: 2, locked: ['SECRET'] });
    const badDim = record({ n: 3, dimensions: ['SECRET'] });
    const badSource = record({ n: 4, source: 'SECRET' });
    const s = await ingestBatch(await writeBatch(home, 'a.json', batch([badId, badLocked, badDim, badSource])), { scan: secretScan });
    expect(s.rejected).toHaveLength(4);
    expect(JSON.stringify(s)).not.toContain('SECRET');
    expect(s.rejected[0].id).toBe('github:x#[REDACTED:test-rule]');
    for (const f of await allFiles(home)) expect(await fs.readFile(f, 'utf8'), f).not.toContain('SECRET');
  });

  it('rejects an update for an unknown id without echoing it', async () => {
    const s = await ingestBatch(await writeBatch(home, 'u.json', updatesBatch([{ id: 'github:SECRET#1', origin: 'ai', dimensions_add: ['SECRET'] }])), { scan: secretScan });
    expect(JSON.stringify(s)).not.toContain('SECRET');
  });
});

describe('cursor and rejected records', () => {
  it('caps the advance just before the oldest rejected record', async () => {
    const good = record({ n: 1, updated_at: '2025-11-10T00:00:00Z' });
    const bad = record({ n: 2, updated_at: '2025-11-05T00:00:00Z', dimensions: ['nope'] });
    const s = await ingestBatch(await writeBatch(home, 'a.json', batch([good, bad])), { scan: cleanScan });
    expect(s.cursor).toEqual({ advanced: true, high_watermark: '2025-11-04T23:59:59.999Z', covered_to: '2025-11-04T23:59:59.999Z', covered_from: '2025-01-01T00:00:00.000Z' });
  });
  it('does not advance when a rejected record has no parseable updated_at', async () => {
    const good = record({ n: 1, updated_at: '2025-11-10T00:00:00Z' });
    const bad = record({ n: 2, updated_at: 'yesterday' });
    const s = await ingestBatch(await writeBatch(home, 'a.json', batch([good, bad])), { scan: cleanScan });
    expect(s.cursor.advanced).toBe(false);
  });
});

describe('fresh clone', () => {
  for (const script of ['index.mjs', 'validate.mjs']) {
    it(`${script} exits 3 with the setup hint`, async () => {
      const empty = await makeHome({ rubric: false, profile: false });
      const r = spawnSync(process.execPath, [join(root, 'scripts', script)], { encoding: 'utf8', env: { ...process.env, BRAGSTASH_HOME: empty } });
      expect(r.status).toBe(3);
      expect(r.stderr).toContain('bragstash is not set up');
    });
  }
});
