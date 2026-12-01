import { describe, it, expect } from 'vitest';
import path from 'node:path';
import * as launchd from '../../scripts/lib/schedulers/launchd.mjs';
import * as systemd from '../../scripts/lib/schedulers/systemd.mjs';
import * as taskscheduler from '../../scripts/lib/schedulers/taskscheduler.mjs';
import * as cron from '../../scripts/lib/schedulers/cron.mjs';
import { buildClaudeArgs } from '../../scripts/lib/claude-args.mjs';
import { runDoctor } from '../../scripts/doctor.mjs';
import { dataRoot } from '../../scripts/lib/paths.mjs';
import { xmlUnescape } from '../schedule/helpers.mjs';

const base = {
  repo: '/Users/First Last/bragstash', nodePath: '/usr/local/bin/node', cadence: 'daily', label: 'dev.bragstash.collect',
  home: '/Users/First Last', logDir: '/tmp/state', dataHome: "/Volumes/My Stash/it's here",
};
const plain = { ...base, dataHome: undefined };
const file = (r, re) => r.files.find((f) => re.test(f.path)).content;

describe('F4 BRAGSTASH_HOME reaches the scheduled job', () => {
  it('launchd EnvironmentVariables carries it', () => {
    const plist = file(launchd.render(base), /\.plist$/);
    const env = plist.split('<key>EnvironmentVariables</key>')[1].split('</dict>')[0];
    expect(xmlUnescape(env)).toContain("<key>BRAGSTASH_HOME</key>\n    <string>/Volumes/My Stash/it's here</string>");
  });
  it('systemd Environment= carries it', () => {
    const svc = file(systemd.render(base), /\.service$/);
    expect(svc).toMatch(/^Environment=.*"BRAGSTASH_HOME=\/Volumes\/My Stash\/it's here"/m);
  });
  it('cron line sets it, quoted', () => {
    const line = cron.render(base).files[0].content;
    expect(line).toContain(`BRAGSTASH_HOME='/Volumes/My Stash/it'\\''s here'`);
  });
  it('task scheduler passes it as a runner argument', () => {
    const xml = file(taskscheduler.render({ ...base, repo: 'C:\\r', nodePath: 'C:\\n\\node.exe', dataHome: 'D:\\My Stash' }), /\.xml$/);
    expect(xmlUnescape(xml)).toContain('<Arguments>"C:\\r\\scripts\\run-scheduled.mjs" --home "D:\\My Stash"</Arguments>');
  });
  it('nothing is added when no data home is given', () => {
    expect(file(launchd.render(plain), /\.plist$/)).not.toContain('BRAGSTASH_HOME');
    expect(file(systemd.render(plain), /\.service$/)).not.toContain('BRAGSTASH_HOME');
    expect(cron.render(plain).files[0].content).not.toContain('BRAGSTASH_HOME');
    expect(file(taskscheduler.render(plain), /\.xml$/)).not.toContain('--home');
  });
});

describe('F4 status reads the installed job data root back', () => {
  it('cron render round-trips through the parser', () => {
    expect(cron.parseDataHome(cron.render(base).files[0].content)).toBe(base.dataHome);
    expect(cron.parseDataHome(cron.render(plain).files[0].content)).toBeNull();
  });
  it('systemd render round-trips through the parser', () => {
    expect(systemd.parseDataHome(file(systemd.render(base), /\.service$/))).toBe(base.dataHome);
    expect(systemd.parseDataHome(file(systemd.render(plain), /\.service$/))).toBeNull();
  });
  it('launchd render round-trips through the parser', () => {
    expect(launchd.parseDataHome(file(launchd.render(base), /\.plist$/))).toBe(base.dataHome);
    expect(launchd.parseDataHome(file(launchd.render(plain), /\.plist$/))).toBeNull();
  });
});

describe('F4 buildClaudeArgs adds the data root when it is outside the repo', () => {
  const headless = { claude_path: '/c', node_path: '/n', allowed_tools: [], disallowed_tools: [] };
  const repo = '/Users/me/bragstash';
  it('adds --add-dir <dataRoot> for an outside data root', () => {
    const args = buildClaudeArgs(headless, repo, { dataRoot: '/Volumes/stash' });
    const i = args.indexOf('--add-dir');
    expect(i).toBeGreaterThan(-1);
    expect(args[i + 1]).toBe('/Volumes/stash');
    expect(args[i + 2].startsWith('--')).toBe(true); // variadic flag is closed before the next value
    expect(args[args.indexOf('--permission-mode') + 1]).toBe('dontAsk');
  });
  it('adds nothing for the in-repo data dir', () => {
    expect(buildClaudeArgs(headless, repo, { dataRoot: path.join(repo, 'data') })).not.toContain('--add-dir');
  });
});

describe('F4 doctor warns when the installed job points at another data root', () => {
  const deps = (sched) => ({
    tracked: async () => [], hooksPath: async () => '.githooks', hookFile: async () => true, settings: async () => ({}),
    runScript: async (name) => (name === 'schedule.mjs' ? { code: 0, json: sched } : name === 'runs.mjs' ? { code: 0, json: { runs: [] } } : { code: 0, json: { ok: true } }),
  });
  const sched = (extra) => ({ installed: true, cadence: 'daily', at: '02:00', on_missed: 'notify', ...extra });
  const check = async (s) => (await runDoctor(deps(sched(s)))).checks.find((c) => c.id === 'schedule');
  it('warns on a different data root', async () => {
    const c = await check({ job_data_root: '/some/other/stash' });
    expect(c.status).toBe('warn');
    expect(c.message).toContain('/some/other/stash');
  });
  it('is ok when the job collects into the current data root', async () => {
    const saved = process.env.BRAGSTASH_HOME;
    delete process.env.BRAGSTASH_HOME;
    try {
      expect((await check({ job_data_root: dataRoot() })).status).toBe('ok');
    } finally {
      if (saved !== undefined) process.env.BRAGSTASH_HOME = saved;
    }
  });
  it('warns when the job carries no data root (installed by an older version)', async () => {
    const saved = process.env.BRAGSTASH_HOME;
    delete process.env.BRAGSTASH_HOME;
    try {
      const c = await check({ job_data_root: null });
      expect(c.status).toBe('warn');
      expect(c.message).toMatch(/re-run \/bragstash:schedule/);
    } finally {
      if (saved !== undefined) process.env.BRAGSTASH_HOME = saved;
    }
  });
  it('warns when the job has none but the current data root is elsewhere', async () => {
    const saved = process.env.BRAGSTASH_HOME;
    process.env.BRAGSTASH_HOME = '/tmp/elsewhere-stash';
    try {
      expect((await check({ job_data_root: null })).status).toBe('warn');
    } finally {
      if (saved === undefined) delete process.env.BRAGSTASH_HOME;
      else process.env.BRAGSTASH_HOME = saved;
    }
  });
});
