import * as launchd from './launchd.mjs';
import * as systemd from './systemd.mjs';
import * as taskscheduler from './taskscheduler.mjs';
import * as cron from './cron.mjs';

// macOS: launchd. Windows: Task Scheduler. Linux: a systemd user timer, else cron.
export async function pickScheduler(platform = process.platform) {
  if (platform === 'darwin') return launchd;
  if (platform === 'win32') return taskscheduler;
  return (await systemd.available()) ? systemd : cron;
}
