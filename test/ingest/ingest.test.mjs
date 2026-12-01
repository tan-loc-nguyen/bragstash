import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import { join } from 'node:path';
import { ingestBatch, retagAll } from '../../scripts/lib/ingest-core.mjs';
import { evidenceFile } from '../../scripts/lib/ids.mjs';
import { readRecord } from '../../scripts/lib/evidence-read.mjs';
import { makeHome, record, batch, writeBatch, cleanScan } from './helpers.mjs';

const saved = process.env.BRAGSTASH_HOME;
let home;
const exists = (p) => fs.access(p).then(() => true, () => false);

beforeEach(async () => {
  home = await makeHome();
  process.env.BRAGSTASH_HOME = home;
});
afterEach(() => {
  if (saved === undefined) delete process.env.BRAGSTASH_HOME;
  else process.env.BRAGSTASH_HOME = saved;
});

describe('ingestBatch', () => {
  it('a valid batch writes evidence and moves the batch to done', async () => {
    const recs = [record({ n: 1 }), record({ n: 2 })];
    const file = await writeBatch(home, 'github-acme-1.json', batch(recs));
    const s = await ingestBatch(file, { scan: cleanScan });
    expect(s).toMatchObject({ op: 'records', source: 'github', scope: 'northwind/api', new: 2, updated: 0, unchanged: 0, rejected: [], redactions: 0, quarantined: [] });
    for (const r of recs) expect(await exists(join(home, evidenceFile(r)))).toBe(true);
    expect(await exists(file)).toBe(false);
    const done = await fs.readdir(join(home, 'inbox', 'done'));
    expect(done).toHaveLength(1);
    expect(done[0]).toMatch(/^github-acme-1\..+\.json$/);
    expect(JSON.parse(await fs.readFile(join(home, 'inbox', 'done', done[0]), 'utf8'))).toMatchObject({ new: 2, source: 'github' });
  });

  it('rerunning the same batch is unchanged', async () => {
    const b = batch([record({ n: 1 }), record({ n: 2 })]);
    await ingestBatch(await writeBatch(home, 'a.json', b), { scan: cleanScan });
    const s = await ingestBatch(await writeBatch(home, 'a.json', b), { scan: cleanScan });
    expect(s).toMatchObject({ new: 0, updated: 0, unchanged: 2 });
  });

  it('a record with a raw field is rejected and not written', async () => {
    const bad = record({ n: 3, diff: '--- a\n+++ b' });
    const s = await ingestBatch(await writeBatch(home, 'a.json', batch([record({ n: 1 }), bad])), { scan: cleanScan });
    expect(s.new).toBe(1);
    expect(s.rejected).toHaveLength(1);
    expect(s.rejected[0]).toMatchObject({ index: 1, id: bad.id });
    expect(s.rejected[0].errors.join(' ')).toMatch(/diff/);
    expect(await exists(join(home, evidenceFile(bad)))).toBe(false);
  });

  it('a dimension that is not in the rubric is rejected', async () => {
    const bad = record({ n: 4, dimensions: ['not-a-dimension'] });
    const s = await ingestBatch(await writeBatch(home, 'a.json', batch([bad])), { scan: cleanScan });
    expect(s.rejected).toHaveLength(1);
    expect(s.rejected[0].errors.join(' ')).toMatch(/dimensions\[0\] is not in the rubric/);
    expect(await readRecord(bad.id)).toBeNull();
  });

  it('an injected scan finding redacts the text and counts it', async () => {
    const scan = async (text) => (text.includes('SECRET')
      ? { redacted: text.replace('SECRET', '[REDACTED:test-rule]'), findings: [{ rule: 'test-rule', start: 0, end: 6 }], unredactable: false }
      : { redacted: text, findings: [], unredactable: false });
    const r = record({ n: 1, summary: 'Rotated SECRET in the deploy job.' });
    const s = await ingestBatch(await writeBatch(home, 'a.json', batch([r])), { scan });
    expect(s.redactions).toBe(1);
    const stored = await readRecord(r.id);
    expect(stored.summary).toBe('Rotated [REDACTED:test-rule] in the deploy job.');
    expect(stored.redactions).toBe(1);
  });

  it('an unredactable record is quarantined and never reaches evidence', async () => {
    const scan = async (text) => ({ redacted: text, findings: [], unredactable: text.includes('SECRET') });
    const r = record({ n: 1, summary: 'Has a SECRET inside.' });
    const file = await writeBatch(home, 'a.json', batch([r, record({ n: 2 })]));
    const s = await ingestBatch(file, { scan });
    expect(s.quarantined).toEqual([r.id]);
    expect(s.new).toBe(1);
    expect(await exists(join(home, evidenceFile(r)))).toBe(false);
    expect((await fs.readdir(join(home, 'inbox', 'quarantine'))).length).toBe(1);
  });

  it('complete:false does not advance the cursor', async () => {
    const s = await ingestBatch(await writeBatch(home, 'a.json', batch([record()], { complete: false })), { scan: cleanScan });
    expect(s.cursor.advanced).toBe(false);
    expect(await exists(join(home, 'state', 'cursors.json'))).toBe(false);
  });

  it('complete:true advances to the newest ingested updated_at, never to now', async () => {
    const recs = [record({ n: 1, updated_at: '2025-11-04T09:12:00Z' }), record({ n: 2, updated_at: '2025-11-10T09:00:00+07:00' })];
    const s = await ingestBatch(await writeBatch(home, 'a.json', batch(recs)), { scan: cleanScan, now: () => new Date('2030-01-01T00:00:00Z') });
    expect(s.cursor).toEqual({ advanced: true, high_watermark: '2025-11-10T02:00:00.000Z', covered_to: '2025-11-30T00:00:00.000Z', covered_from: '2025-01-01T00:00:00.000Z' });
    const cursors = JSON.parse(await fs.readFile(join(home, 'state', 'cursors.json'), 'utf8'));
    expect(cursors['github|northwind/api'].high_watermark).toBe('2025-11-10T02:00:00.000Z');
  });

  it('parses BOM and CRLF batch', async () => {
    const file = await writeBatch(home, 'a.json', batch([record()]), { bom: true, crlf: true });
    const s = await ingestBatch(file, { scan: cleanScan });
    expect(s.new).toBe(1);
  });

  it('same id from two scopes stays one record', async () => {
    await ingestBatch(await writeBatch(home, 'a.json', batch([record({ scope: 'northwind/api' })])), { scan: cleanScan });
    const second = batch([record({ scope: 'mentions', dimensions: ['collaboration'] })], { scope: 'mentions' });
    const s = await ingestBatch(await writeBatch(home, 'b.json', second), { scan: cleanScan });
    expect(s.updated).toBe(1);
    const stored = await readRecord(record().id);
    expect(stored.scope).toBe('northwind/api');
    expect(stored.dimensions).toContain('collaboration');
  });

  it('rule-tags new records', async () => {
    const r = record({ n: 1, kind: 'pr-reviewed', role: 'reviewer', title: 'Incident review for checkout' });
    await ingestBatch(await writeBatch(home, 'a.json', batch([r])), { scan: cleanScan });
    const stored = await readRecord(r.id);
    expect(stored.dimensions).toEqual(expect.arrayContaining(['technical-decision-making', 'operational-excellence']));
    expect(stored.dimension_origin.rule).toEqual(expect.arrayContaining(['technical-decision-making', 'operational-excellence']));
  });

  it('an op:updates batch adds dimensions with origin recorded', async () => {
    const r = record({ n: 1 });
    await ingestBatch(await writeBatch(home, 'a.json', batch([r])), { scan: cleanScan });
    const upd = { op: 'updates', source: 'github', scope: 'northwind/api', connector: 'mcp__github', agent: 'claude-code', complete: true,
      window: { from: '2025-10-01T00:00:00Z', to: '2025-11-30T00:00:00Z' },
      updates: [{ id: r.id, origin: 'manual', dimensions_add: ['collaboration'], impact: 'Fewer failed checkouts' }, { id: 'github:missing#9', origin: 'ai', dimensions_add: [] }] };
    const s = await ingestBatch(await writeBatch(home, 'u.json', upd), { scan: cleanScan });
    expect(s).toMatchObject({ op: 'updates', updated: 1, new: 0 });
    expect(s.rejected).toHaveLength(1);
    const stored = await readRecord(r.id);
    expect(stored.dimension_origin.manual).toEqual(['collaboration']);
    expect(stored.locked).toEqual(expect.arrayContaining(['dimensions', 'impact']));
  });

  it('an update with a dimension outside the rubric is rejected', async () => {
    const r = record({ n: 1 });
    await ingestBatch(await writeBatch(home, 'a.json', batch([r])), { scan: cleanScan });
    const upd = { op: 'updates', source: 'github', scope: 's', connector: 'c', agent: 'claude-code', complete: true,
      window: { from: '2025-10-01T00:00:00Z', to: '2025-11-30T00:00:00Z' },
      updates: [{ id: r.id, origin: 'ai', dimensions_add: ['nope'] }] };
    const s = await ingestBatch(await writeBatch(home, 'u.json', upd), { scan: cleanScan });
    expect(s.rejected).toHaveLength(1);
    expect((await readRecord(r.id)).dimensions).toEqual([]);
  });
});

describe('retagAll', () => {
  it('re-applies rules without removing dimensions', async () => {
    const r = record({ n: 1, kind: 'pr-reviewed', role: 'reviewer', dimensions: ['collaboration'] });
    await ingestBatch(await writeBatch(home, 'a.json', batch([r])), { scan: cleanScan });
    // rubric gains a rule later
    const rubric = (await fs.readFile(join(home, 'rubric.yml'), 'utf8')).replace('rule: { keywords: [incident] }', 'rule: { kinds: [pr-reviewed] }');
    await fs.writeFile(join(home, 'rubric.yml'), rubric);
    const out = await retagAll();
    expect(out.retagged).toBe(1);
    expect((await readRecord(r.id)).dimensions).toEqual(expect.arrayContaining(['collaboration', 'technical-decision-making', 'operational-excellence']));
    expect((await retagAll()).retagged).toBe(0);
  });
});
