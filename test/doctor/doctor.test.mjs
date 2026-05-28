import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { runDoctor } from '../../scripts/doctor.mjs';

let home;
beforeEach(async () => {
  home = await fs.mkdtemp(path.join(os.tmpdir(), 'bragstash-p6-'));
  process.env.BRAGSTASH_HOME = home;
});
afterEach(async () => {
  delete process.env.BRAGSTASH_HOME;
  await fs.rm(home, { recursive: true, force: true });
});

const scripts = {
  'validate.mjs': { code: 0, json: { ok: true, errors: [], secret_findings: 0, tracked_data_files: [] } },
  'schedule.mjs': { code: 0, json: { installed: true, cadence: 'daily', at: '02:00', on_missed: 'notify' } },
  'runs.mjs': { code: 0, json: { runs: [] } },
};
const deps = (over = {}) => ({
  tracked: async () => [],
  hooksPath: async () => '.githooks',
  hookFile: async () => true,
  settings: async () => ({}),
  runScript: async (name) => over.scripts?.[name] ?? scripts[name],
  ...over,
});
const byId = (res, id) => res.checks.find((c) => c.id === id);

describe('doctor', () => {
  it('reports every check id, all ok on a healthy setup', async () => {
    const res = await runDoctor(deps());
    expect(res.checks.map((c) => c.id)).toEqual(['git-tracked-data', 'hooks-path', 'user-allow-rules', 'schema', 'example-config', 'rubric-rules', 'schedule', 'recent-runs', 'quarantine']);
    expect(res.checks.every((c) => c.status === 'ok')).toBe(true);
  });

  it('a tracked data/ file fails git-tracked-data', async () => {
    const res = await runDoctor(deps({ tracked: async () => ['data/profile.yml'] }));
    expect(byId(res, 'git-tracked-data').status).toBe('fail');
    expect(byId(res, 'git-tracked-data').message).toContain('data/profile.yml');
  });

  it('without a git checkout it warns instead of crashing', async () => {
    const boom = async () => { throw new Error('fatal: not a git repository'); };
    const res = await runDoctor(deps({ tracked: boom, hooksPath: boom }));
    expect(byId(res, 'git-tracked-data').status).toBe('warn');
    expect(byId(res, 'git-tracked-data').message).toMatch(/git checkout/);
    expect(byId(res, 'hooks-path').status).toBe('warn');
  });

  it('warns when core.hooksPath is not .githooks', async () => {
    const res = await runDoctor(deps({ hooksPath: async () => '' }));
    expect(byId(res, 'hooks-path').status).toBe('warn');
  });

  it('warns on broad allow rules and on auto / bypassPermissions, mentioning dontAsk', async () => {
    let res = await runDoctor(deps({ settings: async () => ({ permissions: { allow: ['Bash', 'Bash(npm test)'] } }) }));
    expect(byId(res, 'user-allow-rules').status).toBe('warn');
    expect(byId(res, 'user-allow-rules').message).toContain('Bash');
    expect(byId(res, 'user-allow-rules').message).toContain('dontAsk');
    res = await runDoctor(deps({ settings: async () => ({ permissions: { defaultMode: 'auto' } }) }));
    expect(byId(res, 'user-allow-rules').status).toBe('warn');
  });

  it('schema fails when validate.mjs exits 1, and points at setup when exit 3', async () => {
    let res = await runDoctor(deps({ scripts: { 'validate.mjs': { code: 1, json: { ok: false, errors: [{ path: 'evidence/x', problems: ['bad'] }], secret_findings: 0, tracked_data_files: [] } } } }));
    expect(byId(res, 'schema').status).toBe('fail');
    res = await runDoctor(deps({ scripts: { 'validate.mjs': { code: 3, json: { error: 'bragstash is not set up — run /bragstash:setup' } } } }));
    expect(byId(res, 'schema').status).toBe('fail');
    expect(byId(res, 'schema').message).toContain('/bragstash:setup');
  });

  it('schedule not installed is a warn, unacknowledged failed runs are a warn', async () => {
    const res = await runDoctor(deps({ scripts: {
      'schedule.mjs': { code: 0, json: { installed: false, cadence: null } },
      'runs.mjs': { code: 0, json: { runs: [{ run_id: 'r1', per_source: { github: { status: 'failed' } } }] } },
    } }));
    expect(byId(res, 'schedule').status).toBe('warn');
    expect(byId(res, 'recent-runs').status).toBe('warn');
  });

  it('counts files in inbox/quarantine', async () => {
    await fs.mkdir(path.join(home, 'inbox', 'quarantine'), { recursive: true });
    await fs.writeFile(path.join(home, 'inbox', 'quarantine', 'a.json'), '{}');
    const res = await runDoctor(deps());
    expect(byId(res, 'quarantine').status).toBe('warn');
    expect(byId(res, 'quarantine').message).toContain('1');
  });

  it('--reconcile lists records with URLs, which only the skill can check', async () => {
    await fs.mkdir(path.join(home, 'evidence', 'github'), { recursive: true });
    const rec = { id: 'github:a/b#1', source: 'github', url: 'https://example.test/a/b/1' };
    await fs.writeFile(path.join(home, 'evidence', 'github', 'x.json'), JSON.stringify(rec));
    const res = await runDoctor(deps({ reconcile: true }));
    expect(res.reconcile).toEqual([{ id: 'github:a/b#1', url: 'https://example.test/a/b/1' }]);
    expect((await runDoctor(deps())).reconcile).toBeUndefined();
  });

  it('hooks-path warns when .githooks/pre-commit is missing', async () => {
    const res = await runDoctor(deps({ hookFile: async () => false }));
    expect(byId(res, 'hooks-path').status).toBe('warn');
    expect(byId(res, 'hooks-path').message).toContain('pre-commit');
  });

  it('schedule installed without schedule.json says to re-run schedule', async () => {
    const res = await runDoctor(deps({ scripts: { 'schedule.mjs': { code: 0, json: { installed: true, cadence: null, at: null, on_missed: 'notify' } } } }));
    expect(byId(res, 'schedule').status).toBe('warn');
    expect(byId(res, 'schedule').message).toContain('re-run /bragstash:schedule');
    expect(byId(res, 'schedule').message).not.toContain('null');
  });

  it('example-config fails on a copied example profile or the example employer, warns on the example rubric', async () => {
    const ex = fileURLToPath(new URL('../../examples/', import.meta.url));
    await fs.copyFile(path.join(ex, 'profile.yml'), path.join(home, 'profile.yml'));
    await fs.copyFile(path.join(ex, 'rubric.yml'), path.join(home, 'rubric.yml'));
    let res = await runDoctor(deps());
    expect(byId(res, 'example-config').status).toBe('fail');
    await fs.writeFile(path.join(home, 'profile.yml'), 'name: Real Person\nemployer: northwind\n');
    res = await runDoctor(deps());
    expect(byId(res, 'example-config').status).toBe('fail');
    await fs.writeFile(path.join(home, 'profile.yml'), 'name: Real Person\nemployer: acme\n');
    res = await runDoctor(deps());
    expect(byId(res, 'example-config').status).toBe('warn'); // rubric still has the example company
    await fs.writeFile(path.join(home, 'rubric.yml'), 'company: Acme\nlevels: [L1]\ndimensions: []\n');
    res = await runDoctor(deps());
    expect(byId(res, 'example-config').status).toBe('ok');
  });

  it('rubric-rules warns on empty rules', async () => {
    await fs.writeFile(path.join(home, 'rubric.yml'), 'company: Acme\nlevels: [L1]\ndimensions:\n  - {id: a, name: A, criteria: {L1: x}, rule: {}}\n  - {id: b, name: B, criteria: {L1: x}, rule: {kinds: [issue]}}\n  - {id: c, name: C, criteria: {L1: x}}\n');
    const res = await runDoctor(deps());
    expect(byId(res, 'rubric-rules').status).toBe('warn');
    expect(byId(res, 'rubric-rules').message).toContain('a');
    expect(byId(res, 'rubric-rules').message).not.toMatch(/\bb\b.*\bc\b/);
  });

  it('the real CLI on a fresh clone exits 3 with the setup hint, not 1', async () => {
    const script = fileURLToPath(new URL('../../scripts/doctor.mjs', import.meta.url));
    const r = spawnSync(process.execPath, [script], { env: { ...process.env, BRAGSTASH_HOME: home }, encoding: 'utf8' });
    expect(r.status).toBe(3);
    expect(r.stderr).toContain('bragstash is not set up — run /bragstash:setup');
    expect(JSON.parse(r.stdout).checks.length).toBeGreaterThan(0);
  });
});
