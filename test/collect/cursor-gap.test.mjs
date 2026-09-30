import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ingestBatch } from '../../scripts/lib/ingest-core.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const notion = fs.readFileSync(join(root, 'skills', 'collect', 'sources', 'notion.md'), 'utf8');
const collector = fs.readFileSync(join(root, 'agents', 'collector.md'), 'utf8');
const INVARIANT = 'never write a `complete:true` batch newer than any window that was not fully fetched in the same run';

const example = JSON.parse(fs.readFileSync(join(root, 'examples', 'batches', 'notion.json'), 'utf8'));
const mk = (n, updated, complete) => ({
  ...example, complete,
  records: [{ ...example.records[0], id: `notion:pricing-wiki/page-${n}`, updated_at: updated, date: updated.slice(0, 10) }],
});

async function run(batches) {
  const home = fs.mkdtempSync(join(os.tmpdir(), 'bragstash-gap-'));
  fs.copyFileSync(join(root, 'examples', 'rubric.yml'), join(home, 'rubric.yml'));
  fs.copyFileSync(join(root, 'examples', 'profile.yml'), join(home, 'profile.yml'));
  fs.mkdirSync(join(home, 'inbox'), { recursive: true });
  process.env.BRAGSTASH_HOME = home;
  let i = 0;
  for (const b of batches) {
    const f = join(home, 'inbox', `b${i++}.json`);
    fs.writeFileSync(f, JSON.stringify(b));
    await ingestBatch(f);
  }
  const p = join(home, 'state', 'cursors.json');
  return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8'))['notion|Pricing wiki']?.high_watermark ?? null : null;
}

describe('cursor never passes an unfetched window', () => {
  const older = '2025-10-05T00:00:00Z';
  const newer = '2025-11-20T00:00:00Z';
  it('why the rule matters: older incomplete + newer complete moves the cursor past the gap', async () => {
    const wm = await run([mk(1, older, false), mk(2, newer, true)]);
    expect(Date.parse(wm)).toBeGreaterThan(Date.parse(older));
  });
  it('the rule: every batch of a truncated run is complete:false, so the cursor does not move', async () => {
    const wm = await run([mk(1, older, false), mk(2, newer, false)]);
    expect(wm).toBeNull();
  });
});

describe('notion.md and collector.md state the invariant', () => {
  it('notion.md pages ascending for backfill, descending for incremental, with the invariant', () => {
    expect(notion).toMatch(/ascending/i);
    expect(notion).toMatch(/descending/i);
    expect(notion).toContain(INVARIANT);
    expect(notion).not.toContain('newer than the truncation point are `true`');
    expect(notion).toMatch(/every batch written in this run is `"complete": false`/);
  });
  it('collector.md carries the invariant', () => {
    expect(collector).toContain(INVARIANT);
  });
});
