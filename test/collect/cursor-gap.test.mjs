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
const mk = (n, updated, complete, window) => ({
  ...example, complete, window,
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
  return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8'))['notion|Pricing wiki'] ?? null : null;
}

// examples/profile.yml has collect_from 2025-06-01.
const W1 = { from: '2025-06-01T00:00:00Z', to: '2025-09-01T00:00:00Z' };
const W2 = { from: '2025-09-01T00:00:00Z', to: '2025-11-30T00:00:00Z' };

describe('ingest enforces coverage-contiguous cursors', () => {
  it('older complete:false + newer complete:true does not move the cursor', async () => {
    const entry = await run([mk(1, '2025-07-05T00:00:00Z', false, W1), mk(2, '2025-11-20T00:00:00Z', true, W2)]);
    expect(entry).toBeNull();
  });
  it('contiguous complete windows advance covered_to', async () => {
    const entry = await run([mk(1, '2025-07-05T00:00:00Z', true, W1), mk(2, '2025-11-20T00:00:00Z', true, W2)]);
    expect(entry.covered_to).toBe('2025-11-30T00:00:00.000Z');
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
