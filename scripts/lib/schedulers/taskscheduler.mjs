import fs from 'node:fs/promises';
import { LABEL, resolveOpts, joinAny, xmlEscape, run } from './common.mjs';

export const mechanism = 'taskscheduler';
const NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const two = (n) => String(n).padStart(2, '0');

export function render(opts) {
  const o = resolveOpts(opts);
  const { hour, minute, weekdays } = o.calendar;
  const start = `2025-01-01T${two(hour)}:${two(minute)}:00`;
  const schedule = weekdays.length === 7
    ? '<ScheduleByDay><DaysInterval>1</DaysInterval></ScheduleByDay>'
    : `<ScheduleByWeek><DaysOfWeek>${weekdays.map((d) => `<${NAMES[d]}/>`).join('')}</DaysOfWeek><WeeksInterval>1</WeeksInterval></ScheduleByWeek>`;
  // Task Scheduler cannot set environment variables; run-scheduled sets PATH itself for the claude it spawns.
  const content = `<?xml version="1.0"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo>
    <Description>bragstash scheduled evidence collection</Description>
    <URI>\\${xmlEscape(o.label)}</URI>
  </RegistrationInfo>
  <Triggers>
    <CalendarTrigger>
      <StartBoundary>${start}</StartBoundary>
      <Enabled>true</Enabled>
      ${schedule}
    </CalendarTrigger>
  </Triggers>
  <Principals>
    <Principal id="Author">
      <LogonType>InteractiveToken</LogonType>
      <RunLevel>LeastPrivilege</RunLevel>
    </Principal>
  </Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <StartWhenAvailable>true</StartWhenAvailable>
    <ExecutionTimeLimit>PT1H</ExecutionTimeLimit>
    <Priority>7</Priority>
  </Settings>
  <Actions Context="Author">
    <Exec>
      <Command>${xmlEscape(o.nodePath)}</Command>
      <Arguments>${xmlEscape(`"${o.script}"${o.dataHome ? ` --home "${o.dataHome}"` : ''}`)}</Arguments>
      <WorkingDirectory>${xmlEscape(o.workdir)}</WorkingDirectory>
    </Exec>
  </Actions>
</Task>
`;
  return { files: [{ path: joinAny(o.logDir, `${o.label}.task.xml`), content }] };
}

const ps = (script, env) => run('powershell', ['-NoProfile', '-NonInteractive', '-Command', script], { env });

export async function install(opts) {
  const o = resolveOpts(opts);
  const [{ path, content }] = render(o).files;
  await fs.mkdir(o.logDir, { recursive: true });
  await fs.writeFile(path, content);
  const r = await ps(
    '$xml = [IO.File]::ReadAllText($env:BRAGSTASH_TASK_XML); Register-ScheduledTask -TaskName $env:BRAGSTASH_TASK_NAME -Xml $xml -Force | Out-Null',
    { BRAGSTASH_TASK_XML: path, BRAGSTASH_TASK_NAME: o.label },
  );
  if (r.code !== 0) throw new Error(`Register-ScheduledTask failed: ${r.stderr.trim() || r.code}`);
}

export async function uninstall({ label = LABEL } = {}) {
  await ps('Unregister-ScheduledTask -TaskName $env:BRAGSTASH_TASK_NAME -Confirm:$false -ErrorAction SilentlyContinue', { BRAGSTASH_TASK_NAME: label });
}

export async function status({ label = LABEL } = {}) {
  const r = await ps('Get-ScheduledTask -TaskName $env:BRAGSTASH_TASK_NAME -ErrorAction Stop | Out-Null', { BRAGSTASH_TASK_NAME: label });
  return { installed: r.code === 0 };
}
