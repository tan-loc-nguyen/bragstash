import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { main } from '../../scripts/schedule.mjs';
import { UsageError } from '../../scripts/lib/cli.mjs';
import { tmpHome, cleanup } from './helpers.mjs';

let home;
const headless = { claude_path: '/c/claude', node_path: '/n/node', allowed_tools: [], disallowed_tools: [], mapped_servers: [], cadence: 'daily' };
const fake = () => ({
  mechanism: 'launchd',
  install: vi.fn(async () => {}),
  uninstall: vi.fn(async () => {}),
  status: vi.fn(async () => ({ installed: true })),
});
beforeEach(async () => {
  home = await tmpHome();
  await fs.mkdir(path.join(home, 'state'), { recursive: true });
  await fs.writeFile(path.join(home, 'state', 'headless.json'), JSON.stringify(headless));
});
afterEach(() => cleanup(home));

describe('schedule CLI main', () => {
  it('on writes schedule.json and installs', async () => {
    const s = fake();
    const out = await main(['on', 'weekdays', '--at', '23:30', '--on-missed', 'catch-up'], { scheduler: s });
    expect(s.install).toHaveBeenCalledTimes(1);
    expect(s.install.mock.calls[0][0]).toMatchObject({ cadence: 'weekdays', at: '23:30', nodePath: '/n/node', claudePath: '/c/claude' });
    expect(out).toMatchObject({ installed: true, cadence: 'weekdays', at: '23:30', on_missed: 'catch-up', mechanism: 'launchd', logged_in_only: true });
    expect(out.next_run).toBeTruthy();
    const saved = JSON.parse(await fs.readFile(path.join(home, 'state', 'schedule.json'), 'utf8'));
    expect(saved).toEqual({ cadence: 'weekdays', at: '23:30', on_missed: 'catch-up', last_slot_handled: null });
  });
  it('on copies the launcher into the data root, records the plugin folder and points the job at the launcher', async () => {
    const s = fake();
    await main(['on', 'daily'], { scheduler: s });
    const launcher = path.join(home, 'state', 'launcher.mjs');
    await expect(fs.access(launcher)).resolves.toBeUndefined();
    expect(s.install.mock.calls[0][0]).toMatchObject({ launcher, dataHome: home });
    const recorded = JSON.parse(await fs.readFile(path.join(home, 'state', 'plugin-root.json'), 'utf8'));
    expect(recorded.root).toBe(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..'));
  });
  it('off removes the launcher', async () => {
    await main(['on', 'daily'], { scheduler: fake() });
    const s = fake();
    s.status = vi.fn(async () => ({ installed: false }));
    await main(['off'], { scheduler: s });
    await expect(fs.access(path.join(home, 'state', 'launcher.mjs'))).rejects.toThrow();
  });
  it('defaults to 02:00 and notify', async () => {
    const out = await main(['on', 'daily'], { scheduler: fake() });
    expect(out).toMatchObject({ at: '02:00', on_missed: 'notify' });
  });
  it('rejects an invalid --at before installing anything', async () => {
    const s = fake();
    await expect(main(['on', 'daily', '--at', '25:00'], { scheduler: s })).rejects.toBeInstanceOf(UsageError);
    expect(s.install).not.toHaveBeenCalled();
  });
  it('rejects bad cadence and bad --on-missed', async () => {
    await expect(main(['on', 'hourly'], { scheduler: fake() })).rejects.toBeInstanceOf(UsageError);
    await expect(main(['on', 'daily', '--on-missed', 'maybe'], { scheduler: fake() })).rejects.toBeInstanceOf(UsageError);
  });
  it('status reports on_missed and logged_in_only', async () => {
    await main(['on', 'daily', '--on-missed', 'catch-up'], { scheduler: fake() });
    const out = await main(['status'], { scheduler: fake() });
    expect(out).toMatchObject({ installed: true, cadence: 'daily', on_missed: 'catch-up', logged_in_only: true });
  });
  it('status with nothing configured', async () => {
    const out = await main(['status'], { scheduler: { ...fake(), status: async () => ({ installed: false }) } });
    expect(out).toMatchObject({ installed: false, cadence: null, on_missed: 'notify', logged_in_only: true });
  });
  it('off uninstalls', async () => {
    const s = fake();
    s.status = vi.fn(async () => ({ installed: false }));
    expect(await main(['off'], { scheduler: s })).toMatchObject({ installed: false });
    expect(s.uninstall).toHaveBeenCalled();
  });
});
