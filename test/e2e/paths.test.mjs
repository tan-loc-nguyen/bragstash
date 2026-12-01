import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const run = (env) => {
  const e = { ...process.env, ...env };
  if (!env.BRAGSTASH_HOME) delete e.BRAGSTASH_HOME;
  const r = spawnSync(process.execPath, ['scripts/cursor.mjs', 'paths'], { cwd: root, env: e, encoding: 'utf8' });
  return { code: r.status, out: JSON.parse(r.stdout) };
};
const tmp = () => fs.mkdtempSync(join(os.tmpdir(), 'bragstash-paths-'));
const seed = (home, { profile = true, rubric = true } = {}) => {
  if (profile) fs.copyFileSync(join(root, 'examples', 'profile.yml'), join(home, 'profile.yml'));
  if (rubric) fs.copyFileSync(join(root, 'examples', 'rubric.yml'), join(home, 'rubric.yml'));
};

describe('cursor.mjs paths', () => {
  it('uses BRAGSTASH_HOME, absolute paths, and lists sources when set up', () => {
    const home = tmp();
    seed(home);
    const { code, out } = run({ BRAGSTASH_HOME: home });
    expect(code).toBe(0);
    expect(out.data_root).toBe(resolve(home));
    expect(out.profile).toBe(join(resolve(home), 'profile.yml'));
    expect(out.rubric).toBe(join(resolve(home), 'rubric.yml'));
    expect(out.inbox).toBe(join(resolve(home), 'inbox'));
    expect(out.drafts).toBe(join(resolve(home), 'inbox', 'drafts'));
    expect(out.output).toBe(join(resolve(home), 'output'));
    expect(out.set_up).toBe(true);
    expect(out.sources[0]).toEqual({ source: 'github', scopes: ['northwind/pricing-api', 'northwind/web-app'] });
    expect(out.sources).toHaveLength(5);
  });

  it('defaults to ~/.bragstash without BRAGSTASH_HOME', () => {
    const { code, out } = run({});
    expect(code).toBe(0);
    expect(out.data_root).toBe(join(os.homedir(), '.bragstash'));
    for (const k of ['profile', 'rubric', 'inbox', 'drafts', 'output']) expect(out[k].startsWith(join(os.homedir(), '.bragstash'))).toBe(true);
  });

  it('missing profile: set_up false, sources [], exit 0 (never 3)', () => {
    const home = tmp();
    const { code, out } = run({ BRAGSTASH_HOME: home });
    expect(code).toBe(0);
    expect(out.set_up).toBe(false);
    expect(out.sources).toEqual([]);
  });

  it('profile without rubric is not set up but still lists sources', () => {
    const home = tmp();
    seed(home, { rubric: false });
    const { code, out } = run({ BRAGSTASH_HOME: home });
    expect(code).toBe(0);
    expect(out.set_up).toBe(false);
    expect(out.sources.length).toBeGreaterThan(0);
  });

  it('invalid profile or rubric never exits 3 or throws', () => {
    const home = tmp();
    fs.writeFileSync(join(home, 'profile.yml'), ': : not yaml [');
    fs.writeFileSync(join(home, 'rubric.yml'), 'nope: true');
    const { code, out } = run({ BRAGSTASH_HOME: home });
    expect(code).toBe(0);
    expect(out.set_up).toBe(false);
    expect(out.sources).toEqual([]);
  });

  it('valid profile with sources: [] is set up with no sources', () => {
    const home = tmp();
    seed(home);
    const p = fs.readFileSync(join(home, 'profile.yml'), 'utf8').replace(/\nsources:[\s\S]*$/, '\nsources: []\n');
    fs.writeFileSync(join(home, 'profile.yml'), p);
    const { code, out } = run({ BRAGSTASH_HOME: home });
    expect(code).toBe(0);
    expect(out.set_up).toBe(true);
    expect(out.sources).toEqual([]);
  });
});
