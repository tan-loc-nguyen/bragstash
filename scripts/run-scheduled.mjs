import { spawn, execFile } from 'node:child_process';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { runCli } from './lib/cli.mjs';
import { NotSetUpError } from './lib/config.mjs';
import { readJson, writeJsonAtomic } from './lib/fsx.mjs';
import { dataPath, dataRoot, repoRoot } from './lib/paths.mjs';
import { LockedError, release as releaseLock } from './lib/lock.mjs';
import * as runsLog from './lib/runs-log.mjs';
import { buildClaudeArgs } from './lib/claude-args.mjs';
import { parseStream } from './lib/stream-parse.mjs';
import { snapshot, changedOutside } from './lib/snapshot.mjs';
import { classifyStart, DEFAULT_AT } from './lib/schedulers/cadence.mjs';
import { dirnameAny } from './lib/schedulers/common.mjs';
import { notify as defaultNotify } from './lib/notify.mjs';

export const TIMEOUT_MS = 60 * 60 * 1000;
const ALLOWED_PREFIXES = ['inbox/', 'state/', 'evidence/'];

// Kills the child and everything it started: its own process group on POSIX, `taskkill /T` on Windows.
function killTree(child, { platform, killProc, execFileFn }) {
  if (platform === 'win32') {
    try { execFileFn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true }, () => {}); } catch { /* already gone */ }
    return;
  }
  try { killProc(-child.pid, 'SIGKILL'); } catch {
    try { child.kill('SIGKILL'); } catch { /* already gone */ }
  }
}

// Resolves with {code, stdout, timedOut}. It cannot hang: on timeout the whole process tree is killed, stdio is
// destroyed and the promise resolves at once, even if a grandchild still holds stdout open. It also resolves
// shortly after `exit` when `close` never comes. The last argument is injectable for tests.
export function spawnClaude({ cmd, args, cwd, env, timeoutMs }, {
  spawnFn = spawn, killProc = process.kill, execFileFn = execFile, platform = process.platform, exitGraceMs = 2000,
} = {}) {
  return new Promise((resolve, reject) => {
    const child = spawnFn(cmd, args, { cwd, env, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true, detached: platform !== 'win32' });
    const chunks = [];
    let timedOut = false;
    let done = false;
    let graceTimer;
    const finish = (code, err) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      clearTimeout(graceTimer);
      if (err) reject(err);
      else resolve({ code, stdout: Buffer.concat(chunks).toString('utf8'), timedOut });
    };
    const timer = setTimeout(() => {
      timedOut = true;
      killTree(child, { platform, killProc, execFileFn });
      for (const stream of [child.stdout, child.stderr]) { try { stream?.destroy(); } catch { /* closed */ } }
      finish(null);
    }, timeoutMs);
    child.stdout.on('data', (c) => chunks.push(c));
    child.on('error', (err) => finish(null, err));
    child.on('exit', (code) => { graceTimer = setTimeout(() => finish(code), exitGraceMs); });
    child.on('close', (code) => finish(code));
  });
}

function spawnValidate({ nodePath, script, cwd, env }) {
  return new Promise((resolve) => {
    execFile(nodePath, [script], { cwd, env, windowsHide: true, timeout: 5 * 60 * 1000, maxBuffer: 16 * 1024 * 1024 }, (err, stdout) => {
      resolve({ code: err ? (typeof err.code === 'number' ? err.code : 1) : 0, stdout: String(stdout ?? '') });
    });
  });
}

async function readState(name) {
  const value = await readJson(dataPath('state', name), null);
  if (value === null) throw new NotSetUpError();
  return value;
}

// The scheduler's environment lacks the user's PATH (verified), so node's and claude's directories
// are prepended to whatever PATH is inherited. On Windows the inherited key may be `Path`: keep its name.
export function jobEnv(headless, base, platform = process.platform) {
  const win = platform === 'win32';
  const key = Object.keys(base).find((k) => k.toLowerCase() === 'path') ?? 'PATH';
  const sep = win ? ';' : ':';
  const dirs = [dirnameAny(headless.node_path), dirnameAny(headless.claude_path), ...(base[key] ? base[key].split(sep) : []), ...(win ? [] : ['/usr/local/bin', '/usr/bin', '/bin'])];
  const env = { ...base };
  for (const k of Object.keys(env)) if (k.toLowerCase() === 'path') delete env[k];
  env[key] = [...new Set(dirs.filter(Boolean))].join(sep);
  return env;
}

// `server` is the MCP server name as in the init event; failures are recorded under `source`.
const mappedServers = (headless) => (headless.mapped_servers ?? []).map((m) => ({ server: m.server, source: m.source }));

const messageOf = (err) => (err && err.message ? err.message : String(err));

async function execute(d, run_id, state) {
  const headless = await readState('headless.json');
  if (!Array.isArray(headless.mapped_servers ?? []) || (headless.mapped_servers ?? []).some((m) => typeof m?.source !== 'string' || typeof m?.server !== 'string')) {
    throw new Error('headless.json mapped_servers must be [{source, server}] — re-run /bragstash:setup');
  }
  const repo = repoRoot();
  const now = d.now();
  // Read after begin: only the lock holder may decide whether the slot is handled.
  const schedule = await readState('schedule.json');
  const at = schedule.at ?? DEFAULT_AT;

  const cfg = { cadence: schedule.cadence, at };
  const { slot, late } = classifyStart(now, cfg);
  if (schedule.last_slot_handled === slot.toISOString()) {
    await d.runs.discard(run_id);
    state.ended = true;
    return { run_id: null, status: 'already-handled', per_source: {} };
  }
  await d.writeJson(dataPath('state', 'schedule.json'), { ...schedule, last_slot_handled: slot.toISOString() });

  if (late) {
    const action = (schedule.on_missed ?? 'notify') === 'catch-up' ? 'caught-up' : 'notified';
    await d.runs.markMissed(run_id, { scheduled_for: slot.toISOString(), action });
    if (action === 'notified') {
      await d.runs.end(run_id, { now });
      state.ended = true;
      await d.notify('bragstash', `bragstash missed the ${at} collection; run /bragstash:collect when convenient`);
      return { run_id, status: 'missed', per_source: {} };
    }
  }

  const before = await d.snapshot(dataRoot());
  const failures = {};
  try {
    const res = await d.spawnClaude({
      cmd: headless.claude_path,
      args: buildClaudeArgs(headless, repo, { dataRoot: dataRoot() }),
      cwd: repo,
      env: jobEnv(headless, d.env, d.platform),
      timeoutMs: TIMEOUT_MS,
    });
    const parsed = parseStream(String(res.stdout ?? '').split(/\r?\n/));
    const problems = [];
    if (res.timedOut) problems.push('timed out after 60 minutes');
    else if (res.code !== 0) problems.push(`exit code ${res.code}`);
    if (!parsed.result) problems.push('no result event');
    else if (parsed.result.is_error) problems.push(`result error (${parsed.result.subtype})`);
    // Under dontAsk a denial means the agent tried something outside the allowlist: the user should see it.
    if (parsed.denials.length) problems.push(`denied: ${[...new Set(parsed.denials)].join(', ')}`);
    if (problems.length) failures.claude = { status: 'failed', error: problems.join('; ') };

    for (const { server, source } of mappedServers(headless)) {
      const found = parsed.servers.find((s) => s.name === server);
      if (found?.status !== 'connected') failures[source] = { status: 'failed', error: 'needs-auth' };
    }
  } catch (err) {
    failures.claude = { status: 'failed', error: `could not run claude: ${messageOf(err)}` };
  }

  try {
    const v = await d.spawnValidate({ nodePath: headless.node_path, script: path.join(repo, 'scripts', 'validate.mjs'), cwd: repo, env: jobEnv(headless, d.env, d.platform) });
    let ok = v.code === 0;
    try { ok = ok && JSON.parse(v.stdout).ok !== false; } catch { ok = false; }
    if (!ok) failures.validate = { status: 'failed', error: `validate failed (exit ${v.code}): ${String(v.stdout).slice(0, 300)}` };
  } catch (err) {
    failures.validate = { status: 'failed', error: `could not run validate: ${messageOf(err)}` };
  }

  const outside = changedOutside(before, await d.snapshot(dataRoot()), ALLOWED_PREFIXES);
  if (outside.length) failures.guard = { status: 'failed', error: `changed outside inbox/state/evidence: ${outside.slice(0, 10).join(', ')}` };

  for (const [name, fields] of Object.entries(failures)) await d.runs.source(run_id, name, fields);
  const run = await d.runs.end(run_id, { now: d.now() });
  state.ended = true;
  const failed = Object.entries(run.per_source).filter(([, s]) => s.status === 'failed');
  state.partial = run.per_source;
  if (failed.length) {
    await d.notify('bragstash collection failed', failed.map(([n, s]) => `${n}: ${s.error ?? 'failed'}`).join('; '));
  }
  return { run_id, status: failed.length ? 'failed' : 'ok', per_source: run.per_source };
}

// A scheduled job exists, so nobody is watching: any failure of the runner itself is recorded
// (pseudo-source `runner`), notified, and the lock freed, even when the log itself is what broke.
async function recordRunnerFailure(d, run_id, err, { ended = false } = {}) {
  const message = messageOf(err);
  try {
    await d.runs.source(run_id, 'runner', { status: 'failed', error: message });
    if (!ended) await d.runs.end(run_id, { now: d.now() });
  } catch { /* the log may be what broke */ }
  await releaseLock({ runId: run_id }).catch(() => {});
  await Promise.resolve(d.notify('bragstash collection failed', `runner: ${message}`)).catch((e) => process.stderr.write(`bragstash: notify failed: ${messageOf(e)}\n`));
  return message;
}

// deps: now, spawnClaude, spawnValidate, notify, snapshot, writeJson, env, platform. Injected by tests; never run a real claude from them.
export async function runScheduled(deps = {}) {
  const d = { now: () => new Date(), spawnClaude, spawnValidate, notify: defaultNotify, snapshot, writeJson: writeJsonAtomic, env: process.env, platform: process.platform, ...deps, runs: { ...runsLog, ...deps.runs } };
  const failed = (message) => ({ run_id: null, status: 'failed', per_source: { runner: { status: 'failed', error: message } } });
  let run_id;
  try {
    ({ run_id } = await d.runs.begin('scheduled', { now: d.now() }));
  } catch (err) {
    if (err instanceof LockedError) {
      try {
        await d.runs.logSkipped('locked', { now: d.now() });
        return { run_id: null, status: 'skipped', per_source: {} };
      } catch (logErr) {
        await Promise.resolve(d.notify('bragstash collection failed', `runner: ${messageOf(logErr)}`)).catch(() => {});
        return failed(messageOf(logErr));
      }
    }
    await Promise.resolve(d.notify('bragstash collection failed', `runner: ${messageOf(err)}`)).catch(() => {});
    throw err;
  }

  const state = { ended: false };
  try {
    return await execute(d, run_id, state);
  } catch (err) {
    // After a successful end the lock is already free; the failure (e.g. notify) is still logged.
    const message = await recordRunnerFailure(d, run_id, err, { ended: state.ended });
    if (err instanceof NotSetUpError) throw err;
    return { run_id, status: 'failed', per_source: { ...state.partial, runner: { status: 'failed', error: message } } };
  } finally {
    await releaseLock({ runId: run_id }).catch(() => {}); // on every path
  }
}

// Entry point for the scheduled job, called by the launcher copied into the data root (scripts/launcher.mjs).
export function cli(argv = process.argv.slice(2)) {
  return runCli(async () => {
    // Task Scheduler cannot set environment variables, so the job passes the data root as `--home <dir>`.
    const i = argv.indexOf('--home');
    if (i > -1 && argv[i + 1]) process.env.BRAGSTASH_HOME = path.resolve(argv[i + 1]);
    const res = await runScheduled();
    if (res.status === 'failed') process.exitCode = 1;
    return res;
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await cli();
