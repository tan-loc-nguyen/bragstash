import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { main } from '../../scripts/uninstall.mjs';
import { UsageError } from '../../scripts/lib/cli.mjs';

const repo = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
let home;
const scheduler = () => ({ mechanism: 'launchd', install: vi.fn(), uninstall: vi.fn(async () => {}), status: vi.fn(async () => ({ installed: false })) });
const seed = async (dir) => {
  await fs.mkdir(path.join(dir, 'evidence', 'github'), { recursive: true });
  await fs.mkdir(path.join(dir, 'state'), { recursive: true });
  await fs.writeFile(path.join(dir, 'profile.yml'), 'name: x\n');
  await fs.writeFile(path.join(dir, 'evidence', 'github', 'a.json'), JSON.stringify({ id: 'github:1', source: 'github' }));
  await fs.writeFile(path.join(dir, 'state', 'launcher.mjs'), '// launcher');
};
const exists = (p) => fs.access(p).then(() => true, () => false);

beforeEach(async () => {
  home = await fs.mkdtemp(path.join(os.tmpdir(), 'bragstash-uninstall-'));
  process.env.BRAGSTASH_HOME = home;
  await seed(home);
});
afterEach(async () => {
  delete process.env.BRAGSTASH_HOME;
  process.exitCode = 0;
  await fs.rm(home, { recursive: true, force: true });
});

describe('uninstall.mjs', () => {
  it('without flags turns the schedule off and keeps the data', async () => {
    const s = scheduler();
    const out = await main([], { scheduler: s });
    expect(s.uninstall).toHaveBeenCalledTimes(1);
    expect(out).toMatchObject({ schedule_removed: true, data_root: home, data_deleted: false, records: 1 });
    expect(await exists(path.join(home, 'profile.yml'))).toBe(true);
    expect(await exists(path.join(home, 'state', 'launcher.mjs'))).toBe(false);
  });

  it('deletes the data root only with --delete-data and the exact path', async () => {
    const out = await main(['--delete-data', '--confirm', home], { scheduler: scheduler() });
    expect(out).toMatchObject({ schedule_removed: true, data_deleted: true });
    expect(await exists(home)).toBe(false);
  });

  it('refuses a --confirm that does not match the data root, and deletes nothing', async () => {
    const out = await main(['--delete-data', '--confirm', path.join(home, '..')], { scheduler: scheduler() });
    expect(out.data_deleted).toBe(false);
    expect(out.refused).toMatch(/does not match/);
    expect(process.exitCode).toBe(1);
    expect(await exists(path.join(home, 'profile.yml'))).toBe(true);
  });

  it('--delete-data without --confirm is a usage error', async () => {
    await expect(main(['--delete-data'], { scheduler: scheduler() })).rejects.toBeInstanceOf(UsageError);
    await expect(main(['--confirm', home], { scheduler: scheduler() })).rejects.toBeInstanceOf(UsageError);
  });

  it('refuses a folder that holds no bragstash data', async () => {
    const empty = await fs.mkdtemp(path.join(os.tmpdir(), 'not-a-stash-'));
    await fs.writeFile(path.join(empty, 'thesis.docx'), 'mine');
    process.env.BRAGSTASH_HOME = empty;
    try {
      const out = await main(['--delete-data', '--confirm', empty], { scheduler: scheduler() });
      expect(out.data_deleted).toBe(false);
      expect(out.refused).toMatch(/no bragstash data/);
      expect(await exists(path.join(empty, 'thesis.docx'))).toBe(true);
    } finally {
      await fs.rm(empty, { recursive: true, force: true });
    }
  });

  it.each([
    ['the home folder', () => os.homedir()],
    ['the filesystem root', () => path.parse(os.homedir()).root],
    ['a folder that contains the plugin', () => path.dirname(repo)],
  ])('refuses %s even with matching --confirm', async (_, dir) => {
    process.env.BRAGSTASH_HOME = dir();
    const out = await main(['--delete-data', '--confirm', dir()], { scheduler: scheduler() });
    expect(out.data_deleted).toBe(false);
    expect(out.refused).toBeTruthy();
  });

  it('still turns the schedule off when it refuses to delete', async () => {
    const s = scheduler();
    await main(['--delete-data', '--confirm', '/nope'], { scheduler: s });
    expect(s.uninstall).toHaveBeenCalledTimes(1);
  });
});
