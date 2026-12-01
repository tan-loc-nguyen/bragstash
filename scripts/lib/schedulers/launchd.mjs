import fs from 'node:fs/promises';
import os from 'node:os';
import { dirname } from 'node:path';
import { LABEL, resolveOpts, joinAny, xmlEscape, xmlUnescape, jobPath, run } from './common.mjs';

export const mechanism = 'launchd';
const plistPath = (home, label) => joinAny(home, 'Library', 'LaunchAgents', `${label}.plist`);
const s = (v) => `<string>${xmlEscape(v)}</string>`;

export function render(opts) {
  const o = resolveOpts(opts);
  const { hour, minute, weekdays } = o.calendar;
  // Every day collapses to one dict without a Weekday key.
  const days = weekdays.length === 7 ? [null] : weekdays;
  const intervals = days
    .map((d) => `    <dict>\n${d === null ? '' : `      <key>Weekday</key>\n      <integer>${d}</integer>\n`}      <key>Hour</key>\n      <integer>${hour}</integer>\n      <key>Minute</key>\n      <integer>${minute}</integer>\n    </dict>`)
    .join('\n');
  const content = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  ${s(o.label)}
  <key>ProgramArguments</key>
  <array>
    ${s(o.nodePath)}
    ${s(o.script)}
  </array>
  <key>WorkingDirectory</key>
  ${s(o.workdir)}
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key>
    ${s(jobPath(o.nodePath))}
    <key>HOME</key>
    ${s(o.home)}${o.dataHome ? `\n    <key>BRAGSTASH_HOME</key>\n    ${s(o.dataHome)}` : ''}
  </dict>
  <key>StartCalendarInterval</key>
  <array>
${intervals}
  </array>
  <key>ProcessType</key>
  <string>Background</string>
  <key>LowPriorityIO</key>
  <true/>
  <key>StandardOutPath</key>
  ${s(joinAny(o.logDir, 'scheduled.out.log'))}
  <key>StandardErrorPath</key>
  ${s(joinAny(o.logDir, 'scheduled.err.log'))}
</dict>
</plist>
`;
  return { files: [{ path: plistPath(o.home, o.label), content }] };
}

export function parseDataHome(content) {
  const m = /<key>BRAGSTASH_HOME<\/key>\s*<string>([^<]*)<\/string>/.exec(content);
  return m ? xmlUnescape(m[1]) : null;
}

const domain = () => `gui/${process.getuid()}`;

export async function install(opts) {
  const o = resolveOpts(opts);
  const [{ path, content }] = render(o).files;
  await fs.mkdir(dirname(path), { recursive: true });
  await fs.mkdir(o.logDir, { recursive: true });
  await run('launchctl', ['bootout', `${domain()}/${o.label}`]); // fine if not loaded yet
  await fs.writeFile(path, content);
  const r = await run('launchctl', ['bootstrap', domain(), path]);
  if (r.code !== 0) throw new Error(`launchctl bootstrap failed: ${r.stderr.trim() || r.code}`);
}

export async function uninstall({ home, label = LABEL } = {}) {
  const path = plistPath(home ?? os.homedir(), label);
  await run('launchctl', ['bootout', `${domain()}/${label}`]);
  await fs.rm(path, { force: true });
}

export async function status({ home, label = LABEL } = {}) {
  const path = plistPath(home ?? os.homedir(), label);
  const present = await fs.access(path).then(() => true, () => false);
  if (!present) return { installed: false };
  const r = await run('launchctl', ['print', `${domain()}/${label}`]);
  const data_root = parseDataHome(await fs.readFile(path, 'utf8').catch(() => ''));
  return { installed: true, loaded: r.code === 0, data_root };
}
