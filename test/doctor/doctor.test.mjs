import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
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
  settings: async () => ({}),
  runScript: async (name) => over.scripts?.[name] ?? scripts[name],
  ...over,
});
const byId = (res, id) => res.checks.find((c) => c.id === id);

describe('doctor', () => {
  it('reports every check id, all ok on a healthy setup', async () => {
    const res = await runDoctor(deps());
    expect(res.checks.map((c) => c.id)).toEqual(['git-tracked-data', 'hooks-path', 'user-allow-rules', 'schema', 'schedule', 'recent-runs', 'quarantine']);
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
});
