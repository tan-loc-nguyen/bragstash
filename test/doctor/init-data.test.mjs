import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { initData } from '../../scripts/init-data.mjs';

let home;
beforeEach(async () => {
  home = await fs.mkdtemp(path.join(os.tmpdir(), 'bragstash-p6-'));
  process.env.BRAGSTASH_HOME = home;
});
afterEach(async () => {
  delete process.env.BRAGSTASH_HOME;
  await fs.rm(home, { recursive: true, force: true });
});

const DIRS = ['evidence', 'inbox/done', 'inbox/quarantine', 'inbox/drafts', 'inputs', 'templates', 'output', 'state'];
const isDir = (p) => fs.stat(p).then((s) => s.isDirectory(), () => false);

describe('init-data', () => {
  it('creates every directory and copies the example profile and rubric', async () => {
    const out = await initData({ installHooks: async () => '.githooks' });
    for (const d of DIRS) expect(await isDir(path.join(home, d)), d).toBe(true);
    expect((await fs.readFile(path.join(home, 'profile.yml'), 'utf8')).length).toBeGreaterThan(0);
    expect((await fs.readFile(path.join(home, 'rubric.yml'), 'utf8')).length).toBeGreaterThan(0);
    expect(out.hooks_path).toBe('.githooks');
    expect(out.created).toContain('profile.yml');
    expect(out.created).toContain('inbox/drafts');
  });

  it('a second run never overwrites an edited profile.yml', async () => {
    await initData({ installHooks: async () => '.githooks' });
    await fs.writeFile(path.join(home, 'profile.yml'), 'name: Edited\n');
    const out = await initData({ installHooks: async () => '.githooks' });
    expect(await fs.readFile(path.join(home, 'profile.yml'), 'utf8')).toBe('name: Edited\n');
    expect(out.created).toEqual([]);
  });

  it('outside a git checkout the hooks path is null instead of a crash', async () => {
    const out = await initData({ installHooks: async () => { throw new Error('not a git repository'); } });
    expect(out.hooks_path).toBeNull();
    expect(await isDir(path.join(home, 'state'))).toBe(true);
  });
});
