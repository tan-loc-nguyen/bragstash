import { resolveOpts, joinAny, run } from './common.mjs';

// Fallback when systemd user is unavailable. cron has no catch-up: a sleeping machine skips the run.
export const mechanism = 'cron';
const MARK = '# bragstash';
const sq = (v) => `'${String(v).replace(/'/g, `'\\''`)}'`;

export function render(opts) {
  const o = resolveOpts(opts);
  const { hour, minute, weekdays } = o.calendar;
  const dow = weekdays.length === 7 ? '*' : weekdays.length === 5 ? '1-5' : weekdays.join(',');
  const log = joinAny(o.logDir, 'scheduled.log');
  const path = `PATH=${sq(`${o.nodePath.replace(/[\\/][^\\/]*$/, '')}:/usr/bin:/bin`)}`;
  const line = `${minute} ${hour} * * ${dow} cd ${sq(o.repo)} && ${path} nice -n 10 ${sq(o.nodePath)} ${sq(o.script)} >> ${sq(log)} 2>&1 ${MARK}`;
  return { files: [{ path: 'crontab', content: `${line}\n` }] };
}

async function current() {
  const r = await run('crontab', ['-l']);
  return r.code === 0 ? r.stdout.split('\n').filter((l) => l.trim()) : [];
}

export async function install(opts) {
  const kept = (await current()).filter((l) => !l.endsWith(MARK));
  const text = [...kept, render(opts).files[0].content.trim()].join('\n') + '\n';
  const r = await run('crontab', ['-'], { input: text });
  if (r.code !== 0) throw new Error(`crontab failed: ${r.stderr.trim() || r.code}`);
}

export async function uninstall() {
  const kept = (await current()).filter((l) => !l.endsWith(MARK));
  await run('crontab', ['-'], { input: kept.length ? kept.join('\n') + '\n' : '' });
}

export async function status() {
  return { installed: (await current()).some((l) => l.endsWith(MARK)) };
}
