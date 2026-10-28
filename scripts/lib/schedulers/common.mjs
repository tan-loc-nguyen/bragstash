import os from 'node:os';
import { execFile } from 'node:child_process';
import path from 'node:path';
import { dataPath } from '../paths.mjs';
import { cadenceToCalendar, DEFAULT_AT } from './cadence.mjs';

export const LABEL = 'dev.bragstash.collect';

// Paths are joined by the separator the repo path already uses, so a Windows path renders the same on any host.
export const sepOf = (p) => (p.includes('\\') && !p.includes('/') ? '\\' : '/');
export const joinAny = (base, ...parts) => [base.replace(/[\\/]+$/, ''), ...parts].join(sepOf(base));
export function dirnameAny(p) {
  const i = Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\'));
  return i <= 0 ? (i === 0 ? '/' : '.') : p.slice(0, i);
}

export const xmlEscape = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');

// Fills defaults and validates cadence and --at (a bad one throws UsageError).
export function resolveOpts(opts) {
  const at = opts.at ?? DEFAULT_AT;
  return {
    ...opts,
    label: opts.label ?? LABEL,
    at,
    home: opts.home ?? os.homedir(),
    logDir: opts.logDir ?? dataPath('state'),
    dataHome: opts.dataHome ?? null,
    script: joinAny(opts.repo, 'scripts', 'run-scheduled.mjs'),
    calendar: cadenceToCalendar(opts.cadence, at),
  };
}

// The data root a scheduled job must be told about: BRAGSTASH_HOME when it is set, or any data root outside the
// repo. null means the job uses the default <repo>/data, which needs no variable.
export function jobDataHome(repo, root, envHome = process.env.BRAGSTASH_HOME) {
  if (envHome) return root;
  const rel = path.relative(repo, root);
  return rel.startsWith('..') || path.isAbsolute(rel) ? root : null;
}

export const xmlUnescape = (s) => String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

// Explicit PATH for the scheduled job: the scheduler's own environment lacks the user's.
export const jobPath = (nodePath) => `${dirnameAny(nodePath)}:/usr/bin:/bin`;

// Never throws: {code, stdout, stderr}; code is null when the command could not start.
export function run(cmd, args, { env, input } = {}) {
  return new Promise((resolve) => {
    const child = execFile(cmd, args, { env: { ...process.env, ...env }, windowsHide: true, timeout: 60000 }, (err, stdout, stderr) => {
      resolve({ code: err ? (typeof err.code === 'number' ? err.code : null) : 0, stdout: String(stdout ?? ''), stderr: String(stderr ?? '') });
    });
    if (input !== undefined) child.stdin.end(input);
  });
}
