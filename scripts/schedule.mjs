import fs from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { runCli, UsageError } from './lib/cli.mjs';
import { NotSetUpError } from './lib/config.mjs';
import { readJson, writeJsonAtomic } from './lib/fsx.mjs';
import { dataPath, dataRoot, repoRoot } from './lib/paths.mjs';
import { cadenceToCalendar, nextSlot, DEFAULT_AT } from './lib/schedulers/cadence.mjs';
import { pickScheduler } from './lib/schedulers/index.mjs';
import { LABEL } from './lib/schedulers/common.mjs';

const ON_MISSED = ['notify', 'catch-up'];
const scheduleFile = () => dataPath('state', 'schedule.json');

async function report(scheduler, schedule) {
  const { installed, data_root } = await scheduler.status();
  const out = {
    installed,
    cadence: schedule?.cadence ?? null,
    at: schedule?.at ?? null,
    on_missed: schedule?.on_missed ?? 'notify',
    mechanism: scheduler.mechanism,
    logged_in_only: true, // LaunchAgents, user timers and InteractiveToken tasks run only in a logged-in session
  };
  if (installed && data_root !== undefined) out.job_data_root = data_root; // null: the job uses the default data dir
  if (installed && schedule) out.next_run = nextSlot(new Date(), schedule).toISOString();
  return out;
}

// deps.scheduler is injectable for tests; real installs are never run from unit tests.
export async function main(argv, deps = {}) {
  let parsed;
  try {
    parsed = parseArgs({ args: argv, options: { at: { type: 'string' }, 'on-missed': { type: 'string' } }, allowPositionals: true, strict: true });
  } catch (err) {
    throw new UsageError(err.message);
  }
  const [cmd, cadence] = parsed.positionals;
  const existing = await readJson(scheduleFile(), null);

  if (cmd === 'on') {
    const at = parsed.values.at ?? existing?.at ?? DEFAULT_AT;
    const onMissed = parsed.values['on-missed'] ?? existing?.on_missed ?? 'notify';
    if (!ON_MISSED.includes(onMissed)) throw new UsageError(`--on-missed must be ${ON_MISSED.join(' or ')}`);
    cadenceToCalendar(cadence, at); // validates both, before anything is installed
    const headless = await readJson(dataPath('state', 'headless.json'), null);
    if (!headless) throw new NotSetUpError();
    const scheduler = deps.scheduler ?? (await pickScheduler());
    // The job runs a launcher kept in the data root, which finds the current plugin folder at run time.
    const launcher = dataPath('state', 'launcher.mjs');
    await fs.mkdir(dataPath('state'), { recursive: true });
    await fs.copyFile(join(repoRoot(), 'scripts', 'launcher.mjs'), launcher);
    await writeJsonAtomic(dataPath('state', 'plugin-root.json'), { root: repoRoot() });
    await scheduler.install({ repo: repoRoot(), launcher, nodePath: headless.node_path, claudePath: headless.claude_path, cadence, at, label: LABEL, dataHome: dataRoot() });
    const schedule = { cadence, at, on_missed: onMissed, last_slot_handled: null };
    await writeJsonAtomic(scheduleFile(), schedule);
    return report(scheduler, schedule);
  }
  if (cmd === 'off') {
    const scheduler = deps.scheduler ?? (await pickScheduler());
    await scheduler.uninstall();
    await fs.rm(dataPath('state', 'launcher.mjs'), { force: true });
    return report(scheduler, existing);
  }
  if (cmd === 'status') {
    return report(deps.scheduler ?? (await pickScheduler()), existing);
  }
  throw new UsageError('usage: schedule.mjs on <daily|weekdays|weekly> [--at HH:MM] [--on-missed notify|catch-up] | off | status');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await runCli(() => main(process.argv.slice(2)));
}
