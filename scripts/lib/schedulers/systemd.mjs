import fs from 'node:fs/promises';
import os from 'node:os';
import { dirname } from 'node:path';
import { LABEL, resolveOpts, joinAny, jobPath, run } from './common.mjs';

export const mechanism = 'systemd';
const unitDir = (home) => joinAny(home, '.config', 'systemd', 'user');
const DAYS = { daily: '', weekdays: 'Mon..Fri ', weekly: 'Mon ' };

// systemd treats backslash and double quote specially inside quotes, % as a specifier and $ as variable expansion.
const q = (v) => `"${String(v).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/%/g, '%%').replace(/\$/g, () => '$$')}"`;
const pct = (v) => String(v).replace(/%/g, '%%');
const two = (n) => String(n).padStart(2, '0');

export function render(opts) {
  const o = resolveOpts(opts);
  const log = pct(joinAny(o.logDir, 'scheduled.log'));
  const service = `[Unit]
Description=bragstash scheduled evidence collection

[Service]
Type=oneshot
WorkingDirectory=${pct(o.workdir)}
ExecStart=${q(o.nodePath)} ${q(o.script)}
Environment=${q(`PATH=${jobPath(o.nodePath)}`)} ${q(`HOME=${o.home}`)}${o.dataHome ? ` ${q(`BRAGSTASH_HOME=${o.dataHome}`)}` : ''}
Nice=10
IOSchedulingClass=idle
StandardOutput=append:${log}
StandardError=append:${log}
`;
  const timer = `[Unit]
Description=bragstash scheduled evidence collection (${o.cadence} at ${o.at})

[Timer]
OnCalendar=${DAYS[o.cadence]}*-*-* ${two(o.calendar.hour)}:${two(o.calendar.minute)}:00
Persistent=true
Unit=${o.label}.service

[Install]
WantedBy=timers.target
`;
  const dir = unitDir(o.home);
  return { files: [{ path: joinAny(dir, `${o.label}.service`), content: service }, { path: joinAny(dir, `${o.label}.timer`), content: timer }] };
}

export function parseDataHome(content) {
  const m = /"BRAGSTASH_HOME=((?:[^"\\]|\\.)*)"/.exec(content);
  return m ? m[1].replace(/\\(.)|%%|\$\$/g, (x, c) => c ?? x[0]) : null;
}

const ctl = (...args) => run('systemctl', ['--user', ...args]);

export async function available() {
  return (await ctl('show-environment')).code === 0;
}

export async function install(opts) {
  const o = resolveOpts(opts);
  await fs.mkdir(o.logDir, { recursive: true });
  for (const { path, content } of render(o).files) {
    await fs.mkdir(dirname(path), { recursive: true });
    await fs.writeFile(path, content);
  }
  await ctl('daemon-reload');
  const r = await ctl('enable', '--now', `${o.label}.timer`);
  if (r.code !== 0) throw new Error(`systemctl enable failed: ${r.stderr.trim() || r.code}`);
}

export async function uninstall({ home = os.homedir(), label = LABEL } = {}) {
  await ctl('disable', '--now', `${label}.timer`);
  for (const ext of ['timer', 'service']) await fs.rm(joinAny(unitDir(home), `${label}.${ext}`), { force: true });
  await ctl('daemon-reload');
}

export async function status({ home = os.homedir(), label = LABEL } = {}) {
  const present = await fs.access(joinAny(unitDir(home), `${label}.timer`)).then(() => true, () => false);
  if (!present) return { installed: false };
  const service = await fs.readFile(joinAny(unitDir(home), `${label}.service`), 'utf8').catch(() => '');
  return { installed: true, active: (await ctl('is-active', `${label}.timer`)).code === 0, data_root: parseDataHome(service) };
}
