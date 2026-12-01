import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const repo = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
let tmp, data, cache;

// A stand-in for an installed plugin version: its run-scheduled.mjs records how it was called.
async function fakeVersion(name, { orphaned = false } = {}) {
  const root = path.join(cache, name);
  await fs.mkdir(path.join(root, 'scripts'), { recursive: true });
  await fs.writeFile(path.join(root, 'scripts', 'run-scheduled.mjs'), `
import fs from 'node:fs';
export async function cli(argv) {
  fs.writeFileSync(${JSON.stringify(path.join(tmp, 'called.json'))}, JSON.stringify({ version: ${JSON.stringify(name)}, argv, home: process.env.BRAGSTASH_HOME }));
}
`);
  if (orphaned) await fs.writeFile(path.join(root, '.orphaned_at'), String(Date.now()));
  return root;
}
const launch = (args = [], env = {}) => {
  const e = { ...process.env, ...env };
  delete e.BRAGSTASH_HOME;
  return spawnSync(process.execPath, [path.join(data, 'state', 'launcher.mjs'), ...args], { encoding: 'utf8', env: e });
};
const called = async () => JSON.parse(await fs.readFile(path.join(tmp, 'called.json'), 'utf8'));
const pointAt = (root) => fs.writeFile(path.join(data, 'state', 'plugin-root.json'), JSON.stringify({ root }));

beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'bragstash-launcher-'));
  data = path.join(tmp, 'data');
  cache = path.join(tmp, 'plugins', 'cache', 'bragstash', 'bragstash');
  await fs.mkdir(path.join(data, 'state'), { recursive: true });
  await fs.mkdir(cache, { recursive: true });
  await fs.copyFile(path.join(repo, 'scripts', 'launcher.mjs'), path.join(data, 'state', 'launcher.mjs'));
});
afterEach(() => fs.rm(tmp, { recursive: true, force: true }));

describe('scheduled-job launcher', () => {
  it('runs the plugin version recorded in plugin-root.json, with the data root it lives in', async () => {
    await pointAt(await fakeVersion('0.2.0'));
    const r = launch(['--home', data]);
    expect(r.status).toBe(0);
    const c = await called();
    expect({ version: c.version, argv: c.argv }).toEqual({ version: '0.2.0', argv: ['--home', data] });
    // The same folder, however the OS spells it (/var vs /private/var on macOS, RUNNER~1 vs runneradmin on Windows).
    expect(await fs.realpath(c.home)).toBe(await fs.realpath(data));
  });

  it('falls back to the newest live sibling version when the recorded one was deleted after an update', async () => {
    await fakeVersion('0.2.0');
    await new Promise((r) => setTimeout(r, 20));
    await fakeVersion('0.3.0');
    await new Promise((r) => setTimeout(r, 20));
    await fakeVersion('0.4.0-orphaned', { orphaned: true });
    await pointAt(path.join(cache, '0.1.0')); // removed by Claude Code
    expect(launch().status).toBe(0);
    expect((await called()).version).toBe('0.3.0');
  });

  it('fails with a clear message when no plugin version is left', async () => {
    await pointAt(path.join(cache, '0.1.0'));
    const r = launch();
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/bragstash plugin.*not found/i);
    expect(r.stderr).toMatch(/\/bragstash:schedule off|uninstall/);
  });
});

describe('record-root SessionStart hook', () => {
  const record = (home) => spawnSync(process.execPath, [path.join(repo, 'scripts', 'record-root.mjs')], { encoding: 'utf8', env: { ...process.env, BRAGSTASH_HOME: home } });
  it('records this plugin folder in state/plugin-root.json, silently', async () => {
    const r = record(data);
    expect(r.status).toBe(0);
    expect(r.stdout).toBe('');
    expect(JSON.parse(await fs.readFile(path.join(data, 'state', 'plugin-root.json'), 'utf8')).root).toBe(repo);
  });
  it('creates nothing for a user who never set up bragstash', async () => {
    const fresh = path.join(tmp, 'never-set-up');
    const r = record(fresh);
    expect(r.status).toBe(0);
    expect(r.stdout).toBe('');
    await expect(fs.access(fresh)).rejects.toThrow();
  });
  it('is registered as a SessionStart hook', async () => {
    const hooks = JSON.parse(await fs.readFile(path.join(repo, 'hooks', 'hooks.json'), 'utf8'));
    const commands = hooks.hooks.SessionStart.flatMap((h) => h.hooks.map((x) => x.command));
    expect(commands).toContain('node "${CLAUDE_PLUGIN_ROOT}/scripts/record-root.mjs"');
  });
});
