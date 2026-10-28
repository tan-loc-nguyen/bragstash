import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeHome, record, batch, writeBatch } from './helpers.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const HINT = 'bragstash is not set up — run /bragstash:setup';
const run = (script, args, home) => spawnSync(process.execPath, [join(root, 'scripts', script), ...args], { encoding: 'utf8', env: { ...process.env, BRAGSTASH_HOME: home } });

describe('CLIs', () => {
  it('missing config gives setup hint (ingest)', async () => {
    const home = await makeHome({ rubric: false, profile: false });
    const file = await writeBatch(home, 'a.json', batch([record()]));
    const r = run('ingest.mjs', [file], home);
    expect(r.status).toBe(3);
    expect(r.stderr).toContain(HINT);
    expect(r.stderr).not.toMatch(/\n\s+at /);
  });

  it('missing config gives setup hint (cursor)', async () => {
    const home = await makeHome({ rubric: false, profile: false });
    const r = run('cursor.mjs', ['since', 'github', 'a/b'], home);
    expect(r.status).toBe(3);
  });

  it('ingest without an argument is a usage error', async () => {
    const home = await makeHome();
    expect(run('ingest.mjs', [], home).status).toBe(2);
  });

  it('end to end: ingest, cursor since, index, tag, validate', async () => {
    const home = await makeHome();
    const file = await writeBatch(home, 'a.json', batch([record({ n: 1, updated_at: '2025-11-20T00:00:00Z' })]));
    const ing = run('ingest.mjs', [file], home);
    expect(ing.status).toBe(0);
    expect(JSON.parse(ing.stdout).new).toBe(1);
    expect(JSON.parse(run('cursor.mjs', ['since', 'github', 'northwind/api'], home).stdout).since).toBe('2025-11-17T00:00:00.000Z');
    expect(JSON.parse(run('cursor.mjs', ['since', 'github', 'other'], home).stdout).since).toBe('2025-01-01T00:00:00Z');
    const idx = JSON.parse(run('index.mjs', [], home).stdout);
    expect(idx).toMatchObject({ records: 1, by_kind: { 'pr-authored': 1 } });
    expect(JSON.parse(run('tag.mjs', [], home).stdout)).toEqual({ retagged: 0 });
    const v = run('validate.mjs', [], home);
    expect(JSON.parse(v.stdout).ok).toBe(true);
    expect(v.status).toBe(0);
  });
});
