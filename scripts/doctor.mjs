import fs from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { join, relative, resolve, isAbsolute } from 'node:path';
import { load as yamlLoad, CORE_SCHEMA } from 'js-yaml';
import { pathToFileURL } from 'node:url';
import { runCli, UsageError } from './lib/cli.mjs';
import { dataPath, dataRoot, repoRoot } from './lib/paths.mjs';
import { trackedDataFiles, currentHooksPath } from './lib/git-safety.mjs';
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

const hookFileExists = () => fs.access(join(repoRoot(), '.githooks', 'pre-commit')).then(() => true, () => false);

async function readIf(file) {
  try { return await fs.readFile(file); } catch (err) { if (err.code === 'ENOENT') return null; throw err; }
}
const parseYaml = (buf) => { try { return yamlLoad(buf.toString('utf8').replace(/^\uFEFF/, ''), { schema: CORE_SCHEMA }); } catch { return null; } };
const emptyRule = (rule) => rule && typeof rule === 'object' && !['kinds', 'roles', 'keywords'].some((k) => Array.isArray(rule[k]) && rule[k].length);

const NO_GIT = "can't check outside a git checkout (for example a plugin-cache install); data safety then relies on the data root being outside any repo";
const INSTALLED = 'does not apply: this is an installed plugin (not a git checkout) and the data root is outside it';
const isInside = (child, parent) => {
  const rel = relative(resolve(parent), resolve(child));
  return rel === '' || !(rel.startsWith('..') || isAbsolute(rel));
};

// Whether the data root sits inside a git work tree, and if so whether that repository ignores it.
async function dataRootGit() {
  const root = dataRoot();
  const dir = await fs.stat(root).then(() => root, () => null);
  if (!dir) return { top: null };
  const top = await exec('git', ['rev-parse', '--show-toplevel'], { cwd: dir }).then((r) => r.stdout.trim(), () => null);
  if (!top) return { top: null };
  const ignored = await exec('git', ['check-ignore', '-q', root], { cwd: top }).then(() => true, () => false);
  return { top, ignored };
}

// A profile in <repo>/data means data from a version that kept it inside the plugin directory.
async function legacyData() {
  const old = join(repoRoot(), 'data');
  if (resolve(old) === resolve(dataRoot())) return null;
  return fs.access(join(old, 'profile.yml')).then(() => old, () => null);
}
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
  reconcile = false, tracked = trackedDataFiles, hooksPath: getHooksPath = currentHooksPath, hookFile = hookFileExists,
  dataRootGit: getDataRootGit = dataRootGit, legacyData: getLegacyData = legacyData,
  settings = loadUserSettings, runScript: run = runScript,
} = {}) {
  const checks = [];
  const add = (id, status, message) => checks.push({ id, status, message });
  // Without a checkout, the repo's own git protections matter only if the data root is inside the plugin directory.
  const noGit = (id, what) => (isInside(dataRoot(), repoRoot()) ? add(id, 'warn', `${what} ${NO_GIT}`) : add(id, 'ok', `${what} ${INSTALLED}`));

  try {
    const files = await tracked();
    if (files.length) add('git-tracked-data', 'fail', `git tracks files under data/: ${files.join(', ')}. Run git rm --cached on them.`);
    else add('git-tracked-data', 'ok', 'git tracks nothing under data/');
  } catch {
    noGit('git-tracked-data', 'git safety');
  }

  try {
    const p = await getHooksPath();
    if (p === '.githooks') {
      if (await hookFile()) add('hooks-path', 'ok', 'core.hooksPath is .githooks and .githooks/pre-commit exists');
      else add('hooks-path', 'warn', 'core.hooksPath is .githooks but .githooks/pre-commit is missing, so nothing blocks a commit of data/');
    } else add('hooks-path', 'warn', `core.hooksPath is ${p ? `"${p}"` : 'not set'}; run node scripts/init-data.mjs to activate the pre-commit hook`);
  } catch {
    noGit('hooks-path', 'the pre-commit hook');
  }

  const g = await getDataRootGit();
  if (!g.top) add('data-root-git', 'ok', `the data root ${dataRoot()} is outside any git repository`);
  else if (g.ignored) add('data-root-git', 'ok', `the data root is inside the git repository at ${g.top}, which ignores it`);
  else add('data-root-git', 'fail', `the data root ${dataRoot()} is inside the git repository at ${g.top}, which does not ignore it; a commit there could publish your evidence. Move the data root or add it to that repository's .gitignore`);

  const legacy = await getLegacyData();
  if (legacy) add('legacy-data', 'warn', `found data from an older version in ${legacy}, but the data root is now ${dataRoot()}. Move it there, or keep using it by setting BRAGSTASH_HOME=${legacy}`);
  else add('legacy-data', 'ok', 'no data left in the plugin directory');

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

  const profileBuf = await readIf(dataPath('profile.yml'));
  const rubricBuf = await readIf(dataPath('rubric.yml'));
  const exProfile = await readIf(join(repoRoot(), 'examples', 'profile.yml'));
  const exRubric = await readIf(join(repoRoot(), 'examples', 'rubric.yml'));
  const profile = profileBuf && parseYaml(profileBuf);
  const rubric = rubricBuf && parseYaml(rubricBuf);
  const exEmployer = exProfile && parseYaml(exProfile)?.employer;
  const exCompany = exRubric && parseYaml(exRubric)?.company;
  if (profileBuf && exProfile && (profileBuf.equals(exProfile) || (exEmployer && profile?.employer === exEmployer))) {
    add('example-config', 'fail', 'profile.yml is still the fictional example (Northwind); run /bragstash:setup to replace it with your own');
  } else if (rubric && exCompany && rubric.company === exCompany) {
    add('example-config', 'warn', `rubric.yml still has the example company "${exCompany}"; replace it with your own via /bragstash:setup`);
  } else add('example-config', 'ok', 'no example configuration in use');

  const emptyIds = (rubric?.dimensions ?? []).filter((d) => d && 'rule' in d && emptyRule(d.rule)).map((d) => d.id);
  if (emptyIds.length) add('rubric-rules', 'warn', `empty rule on: ${emptyIds.join(', ')}. An empty rule tags nothing; give it kinds, roles or keywords, or remove it.`);
  else add('rubric-rules', 'ok', 'no empty rubric rules');

  const s = await run('schedule.mjs', ['status']);
  if (s.json?.installed && (!s.json.cadence || !s.json.at)) add('schedule', 'warn', 'installed but no schedule settings — re-run /bragstash:schedule');
  else if (s.json?.installed && 'job_data_root' in s.json && (s.json.job_data_root === null || resolve(s.json.job_data_root) !== resolve(dataRoot()))) {
    const where = s.json.job_data_root ?? 'no fixed data folder (it was installed by an older version)';
    add('schedule', 'warn', `the installed job collects into ${where} but the current data root is ${dataRoot()}; re-run /bragstash:schedule to point it at the right one`);
  } else if (s.json?.installed) add('schedule', 'ok', `${s.json.cadence} at ${s.json.at}, on_missed ${s.json.on_missed}`);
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
  if (v.code === 3) out.not_set_up = true;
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
    if (result.not_set_up) {
      process.exitCode = 3; // not set up takes precedence over a failed check
      process.stderr.write(SETUP + '\n');
    } else if (result.checks.some((c) => c.status === 'fail')) process.exitCode = 1;
    return result;
  });
}
