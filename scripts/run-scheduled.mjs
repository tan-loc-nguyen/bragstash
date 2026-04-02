import { spawn, execFile } from 'node:child_process';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { runCli } from './lib/cli.mjs';
import { NotSetUpError } from './lib/config.mjs';
import { readJson, writeJsonAtomic } from './lib/fsx.mjs';
import { dataPath, dataRoot, repoRoot } from './lib/paths.mjs';
import { LockedError } from './lib/lock.mjs';
import * as runsLog from './lib/runs-log.mjs';
import { buildClaudeArgs } from './lib/claude-args.mjs';
import { parseStream } from './lib/stream-parse.mjs';
import { snapshot, changedOutside } from './lib/snapshot.mjs';
import { classifyStart } from './lib/schedulers/cadence.mjs';
import { notify as defaultNotify } from './lib/notify.mjs';

export const TIMEOUT_MS = 60 * 60 * 1000;
const ALLOWED_PREFIXES = ['inbox/', 'state/', 'evidence/'];

function spawnClaude({ cmd, args, cwd, env, timeoutMs }) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd, env, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
    const chunks = [];
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; child.kill('SIGKILL'); }, timeoutMs);
    child.stdout.on('data', (c) => chunks.push(c));
    child.on('error', (err) => { clearTimeout(timer); reject(err); });
    child.on('close', (code) => { clearTimeout(timer); resolve({ code, stdout: Buffer.concat(chunks).toString('utf8'), timedOut }); });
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

// The scheduler's environment lacks the user's PATH (verified): set it explicitly.
function jobEnv(headless, base) {
  const dirs = [path.dirname(headless.node_path), path.dirname(headless.claude_path), '/usr/local/bin', '/usr/bin', '/bin'];
  return { ...base, PATH: [...new Set(dirs)].join(path.delimiter) };
}

const mappedServers = (headless) => (headless.mapped_servers ?? []).map((m) => (typeof m === 'string' ? { server: m, source: m } : { server: m.server ?? m.name ?? m.source, source: m.source ?? m.server ?? m.name }));

// deps: now, spawnClaude, spawnValidate, notify, env. Injected by tests; never run a real claude from them.
export async function runScheduled(deps = {}) {
  const d = { now: () => new Date(), spawnClaude, spawnValidate, notify: defaultNotify, env: process.env, ...deps };
  const headless = await readState('headless.json');
  const schedule = await readState('schedule.json');
  const repo = repoRoot();
  const now = d.now();

  let run_id;
  try {
    ({ run_id } = await runsLog.begin('scheduled', { now }));
  } catch (err) {
    if (!(err instanceof LockedError)) throw err;
    await runsLog.logSkipped('locked', { now });
    return { run_id: null, status: 'skipped', per_source: {} };
  }

  let ended = false;
  try {
    const cfg = { cadence: schedule.cadence, at: schedule.at };
    const { slot, late } = classifyStart(now, cfg);
    if (schedule.last_slot_handled === slot.toISOString()) {
      ended = true;
      await runsLog.discard(run_id);
      return { run_id: null, status: 'already-handled', per_source: {} };
    }
    await writeJsonAtomic(dataPath('state', 'schedule.json'), { ...schedule, last_slot_handled: slot.toISOString() });

    if (late) {
      const action = (schedule.on_missed ?? 'notify') === 'catch-up' ? 'caught-up' : 'notified';
      await runsLog.markMissed(run_id, { scheduled_for: slot.toISOString(), action });
      if (action === 'notified') {
        ended = true;
        await runsLog.end(run_id, { now });
        await d.notify('bragstash', `bragstash missed the ${schedule.at} collection; run /bragstash:collect when convenient`);
        return { run_id, status: 'missed', per_source: {} };
      }
    }

    const before = await snapshot(dataRoot());
    const failures = {};
    try {
      const res = await d.spawnClaude({
        cmd: headless.claude_path,
        args: buildClaudeArgs(headless, repo, { dataRoot: dataRoot() }),
        cwd: repo,
        env: jobEnv(headless, d.env),
        timeoutMs: TIMEOUT_MS,
      });
      const parsed = parseStream(String(res.stdout ?? '').split(/\r?\n/));
      const problems = [];
      if (res.timedOut) problems.push('timed out after 60 minutes');
      else if (res.code !== 0) problems.push(`exit code ${res.code}`);
      if (!parsed.result) problems.push('no result event');
      else if (parsed.result.is_error) problems.push(`result error (${parsed.result.subtype})`);
      if (problems.length) failures.claude = { status: 'failed', error: problems.join('; ') };
      else if (parsed.denials.length) failures.claude = { status: 'partial', error: `denied: ${[...new Set(parsed.denials)].join(', ')}` };

      for (const { server, source } of mappedServers(headless)) {
        const found = parsed.servers.find((s) => s.name === server);
        if (found?.status !== 'connected') failures[source] = { status: 'failed', error: 'needs-auth' };
      }
    } catch (err) {
      failures.claude = { status: 'failed', error: `could not run claude: ${err.message}` };
    }

    try {
      const v = await d.spawnValidate({ nodePath: headless.node_path, script: path.join(repo, 'scripts', 'validate.mjs'), cwd: repo, env: jobEnv(headless, d.env) });
      let ok = v.code === 0;
      try { ok = ok && JSON.parse(v.stdout).ok !== false; } catch { ok = false; }
      if (!ok) failures.validate = { status: 'failed', error: `validate failed (exit ${v.code}): ${String(v.stdout).slice(0, 300)}` };
    } catch (err) {
      failures.validate = { status: 'failed', error: `could not run validate: ${err.message}` };
    }

    const outside = changedOutside(before, await snapshot(dataRoot()), ALLOWED_PREFIXES);
    if (outside.length) failures.guard = { status: 'failed', error: `changed outside inbox/state/evidence: ${outside.slice(0, 10).join(', ')}` };

    for (const [name, fields] of Object.entries(failures)) await runsLog.source(run_id, name, fields);
    ended = true;
    const run = await runsLog.end(run_id, { now: d.now() });
    const failed = Object.entries(run.per_source).filter(([, s]) => s.status === 'failed');
    if (failed.length) {
      await d.notify('bragstash collection failed', failed.map(([n, s]) => `${n}: ${s.error ?? 'failed'}`).join('; '));
    }
    return { run_id, status: failed.length ? 'failed' : 'ok', per_source: run.per_source };
  } finally {
    if (!ended) await runsLog.end(run_id, { now: d.now() }).catch(() => {}); // always release the lock
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await runCli(async () => {
    const res = await runScheduled();
    if (res.status === 'failed') process.exitCode = 1;
    return res;
  });
}
