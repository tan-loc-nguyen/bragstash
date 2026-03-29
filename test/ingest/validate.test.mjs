import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import { join } from 'node:path';
import { validateStash } from '../../scripts/validate.mjs';
import { ingestBatch } from '../../scripts/lib/ingest-core.mjs';
import { evidenceFile } from '../../scripts/lib/ids.mjs';
import { makeHome, record, batch, writeBatch, cleanScan } from './helpers.mjs';

const saved = process.env.BRAGSTASH_HOME;
let home;
const noTracked = async () => [];

beforeEach(async () => {
  home = await makeHome();
  process.env.BRAGSTASH_HOME = home;
  await ingestBatch(await writeBatch(home, 'a.json', batch([record()])), { scan: cleanScan });
});
afterEach(() => {
  if (saved === undefined) delete process.env.BRAGSTASH_HOME;
  else process.env.BRAGSTASH_HOME = saved;
});

describe('validateStash', () => {
  it('a clean stash is ok', async () => {
    const r = await validateStash({ scan: cleanScan, tracked: noTracked });
    expect(r).toEqual({ ok: true, errors: [], secret_findings: 0, tracked_data_files: [] });
  });

  it('a hand-placed evidence file with a raw field fails and lists its path', async () => {
    const bad = record({ n: 9, body: 'raw text' });
    const rel = evidenceFile(bad);
    await fs.mkdir(join(home, 'evidence', 'github'), { recursive: true });
    await fs.writeFile(join(home, rel), JSON.stringify(bad));
    const r = await validateStash({ scan: cleanScan, tracked: noTracked });
    expect(r.ok).toBe(false);
    const err = r.errors.find((e) => e.path === rel);
    expect(err.problems.join(' ')).toMatch(/body/);
  });

  it('an injected scan finding is counted and fails', async () => {
    const scan = async (t) => ({ redacted: t, findings: t.includes('Add retry') ? [{ rule: 'x', start: 0, end: 1 }] : [], unredactable: false });
    const r = await validateStash({ scan, tracked: noTracked });
    expect(r.secret_findings).toBeGreaterThan(0);
    expect(r.ok).toBe(false);
  });

  it('does not scan inbox/done or inbox/quarantine', async () => {
    await fs.mkdir(join(home, 'inbox', 'quarantine'), { recursive: true });
    await fs.writeFile(join(home, 'inbox', 'quarantine', 'q.json'), 'SECRET');
    const scan = async (t) => ({ redacted: t, findings: t.includes('SECRET') ? [{ rule: 'x', start: 0, end: 1 }] : [], unredactable: false });
    expect((await validateStash({ scan, tracked: noTracked })).secret_findings).toBe(0);
  });

  it('tracked data files fail the check', async () => {
    const r = await validateStash({ scan: cleanScan, tracked: async () => ['data/evidence/x.json'] });
    expect(r.ok).toBe(false);
    expect(r.tracked_data_files).toEqual(['data/evidence/x.json']);
  });
});
