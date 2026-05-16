import fs from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runCli, UsageError } from './lib/cli.mjs';
import { dataPath, repoRoot } from './lib/paths.mjs';
import { trackedDataFiles } from './lib/git-safety.mjs';
import { listRecords } from './lib/evidence-read.mjs';
import { broadAllowRules, riskyDefaultMode, loadUserSettings } from './lib/user-settings.mjs';

const exec = promisify(execFile);

// Spawns `node scripts/<name>` and returns {code, json}. A non-zero exit still carries the JSON on stdout.
async function runScript(name, args = []) {
  try {
    const { stdout } = await exec(process.execPath, [join(repoRoot(), 'scripts', name), ...args], { cwd: repoRoot() });
    return { code: 0, json: JSON.parse(stdout) };
  } catch (err) {
    let json = null;
    try { json = JSON.parse(err.stdout); } catch { /* no JSON */ }
    return { code: typeof err.code === 'number' ? err.code : 1, json, stderr: err.stderr };
  }
}

async function hooksPath() {
  const { stdout } = await exec('git', ['config', '--get', 'core.hooksPath'], { cwd: repoRoot() }).catch((err) => {
    if (err.code === 1) return { stdout: '' }; // key not set
    throw err;
  });
  return stdout.trim();
}

const NO_GIT = "can't check outside a git checkout (for example a plugin-cache install); data safety then relies on the data root being outside any repo";
const SETUP = 'bragstash is not set up — run /bragstash:setup';

async function quarantineCount() {
  try {
    return (await fs.readdir(dataPath('inbox', 'quarantine'))).filter((f) => f.endsWith('.json')).length;
  } catch (err) {
    if (err.code === 'ENOENT') return 0;
    throw err;
  }
}

export async function runDoctor({
  reconcile = false, tracked = trackedDataFiles, hooksPath: getHooksPath = hooksPath,
  settings = loadUserSettings, runScript: run = runScript,
} = {}) {
  const checks = [];
  const add = (id, status, message) => checks.push({ id, status, message });

  try {
    const files = await tracked();
    if (files.length) add('git-tracked-data', 'fail', `git tracks files under data/: ${files.join(', ')}. Run git rm --cached on them.`);
    else add('git-tracked-data', 'ok', 'git tracks nothing under data/');
  } catch {
    add('git-tracked-data', 'warn', `git safety ${NO_GIT}`);
  }

  try {
    const p = await getHooksPath();
    if (p === '.githooks') add('hooks-path', 'ok', 'core.hooksPath is .githooks');
    else add('hooks-path', 'warn', `core.hooksPath is ${p ? `"${p}"` : 'not set'}; run node scripts/init-data.mjs to activate the pre-commit hook`);
  } catch {
    add('hooks-path', 'warn', `the pre-commit hook ${NO_GIT}`);
  }

  const user = await settings();
  const broad = broadAllowRules(user);
  const mode = riskyDefaultMode(user);
  if (broad.length || mode) {
    const parts = [];
    if (broad.length) parts.push(`broad allow rules in your Claude settings: ${broad.join(', ')}`);
    if (mode) parts.push(`defaultMode is ${mode}`);
    add('user-allow-rules', 'warn', `${parts.join('; ')}. Scheduled runs force dontAsk, but your allow rules still apply to them.`);
  } else add('user-allow-rules', 'ok', 'no broad allow rules in your Claude settings');

  const v = await run('validate.mjs');
  if (v.code === 3) add('schema', 'fail', SETUP);
  else if (v.json?.ok) add('schema', 'ok', 'data/ passes validation');
  else if (v.json) add('schema', 'fail', `validation failed: ${v.json.errors?.length ?? 0} bad file(s), ${v.json.secret_findings ?? 0} secret finding(s)`);
  else add('schema', 'fail', 'validate.mjs did not produce a result');

  const s = await run('schedule.mjs', ['status']);
  if (s.json?.installed) add('schedule', 'ok', `${s.json.cadence} at ${s.json.at}, on_missed ${s.json.on_missed}`);
  else if (s.code === 3) add('schedule', 'warn', SETUP);
  else if (s.json) add('schedule', 'warn', 'no schedule installed (optional: /bragstash:schedule)');
  else add('schedule', 'warn', 'schedule.mjs did not produce a result');

  const r = await run('runs.mjs', ['unacked']);
  const unacked = r.json?.runs ?? null;
  if (unacked === null) add('recent-runs', 'warn', 'runs.mjs did not produce a result');
  else if (unacked.length) add('recent-runs', 'warn', `${unacked.length} unacknowledged failed or missed run(s); see /bragstash:runs`);
  else add('recent-runs', 'ok', 'no unacknowledged failures');

  const q = await quarantineCount();
  if (q) add('quarantine', 'warn', `${q} record(s) in inbox/quarantine (secret detected); review and delete them`);
  else add('quarantine', 'ok', 'quarantine is empty');

  const out = { checks };
  if (reconcile) {
    // Whether a URL still resolves needs the connector, so the doctor skill checks them.
    out.reconcile = (await listRecords()).filter((rec) => rec.url).map((rec) => ({ id: rec.id, url: rec.url }));
  }
  return out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runCli(async () => {
    const extra = process.argv.slice(2).filter((a) => a !== '--reconcile');
    if (extra.length) throw new UsageError('usage: node scripts/doctor.mjs [--reconcile]');
    const result = await runDoctor({ reconcile: process.argv.includes('--reconcile') });
    if (result.checks.some((c) => c.status === 'fail')) process.exitCode = 1;
    return result;
  });
}
