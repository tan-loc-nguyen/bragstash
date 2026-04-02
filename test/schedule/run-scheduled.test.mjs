import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import { runScheduled } from '../../scripts/run-scheduled.mjs';
import { list, unacked } from '../../scripts/lib/runs-log.mjs';
import { acquire } from '../../scripts/lib/lock.mjs';
import { tmpHome, cleanup } from './helpers.mjs';

let home;
const state = (f) => path.join(home, 'state', f);
const writeState = async (name, obj) => {
  await fs.mkdir(path.join(home, 'state'), { recursive: true });
  await fs.writeFile(state(name), JSON.stringify(obj));
};
const readState = async (name) => JSON.parse(await fs.readFile(state(name), 'utf8'));

const headless = {
  claude_path: '/usr/local/bin/claude', node_path: '/usr/local/bin/node', allowed_tools: [], disallowed_tools: [],
  mapped_servers: ['claude.ai Google Drive'], cadence: 'daily',
};
// Monday 2025-11-30
const at = (h, m = 0) => new Date(2025, 10, 30, h, m);

function stream({ driveStatus = 'connected', isError = false } = {}) {
  return [
    { type: 'system', subtype: 'hook_started' },
    { type: 'system', subtype: 'init', mcp_servers: [{ name: 'claude.ai Google Drive', status: driveStatus }, { name: 'leetcode', status: 'failed' }] },
    { type: 'result', subtype: 'success', is_error: isError, result: 'ok', permission_denials: [] },
  ].map((e) => JSON.stringify(e)).join('\n');
}

function deps(over = {}) {
  return {
    now: () => at(2, 10),
    spawnClaude: vi.fn(async () => ({ code: 0, stdout: stream(), timedOut: false })),
    spawnValidate: vi.fn(async () => ({ code: 0, stdout: JSON.stringify({ ok: true, errors: [] }) })),
    notify: vi.fn(async () => {}),
    ...over,
  };
}

beforeEach(async () => {
  home = await tmpHome();
  await writeState('headless.json', headless);
  await writeState('schedule.json', { cadence: 'daily', at: '02:00', on_missed: 'notify', last_slot_handled: null });
});
afterEach(async () => { process.exitCode = undefined; await cleanup(home); });

describe('run-scheduled', () => {
  it('an all-ok stream collects, does not notify and releases the lock', async () => {
    const d = deps();
    const res = await runScheduled(d);
    expect(res.status).toBe('ok');
    expect(d.notify).not.toHaveBeenCalled();
    expect(d.spawnClaude).toHaveBeenCalledTimes(1);
    expect(d.spawnValidate).toHaveBeenCalledTimes(1);
    const lock = await acquire();
    await lock.release();
    const [run] = await list(1);
    expect(run.mode).toBe('scheduled');
    expect(run.finished).toBeTruthy();
  });

  it('spawns claude with stdin ignored, explicit PATH, a 60 minute timeout and dontAsk', async () => {
    const d = deps();
    await runScheduled(d);
    const call = d.spawnClaude.mock.calls[0][0];
    expect(call.cmd).toBe('/usr/local/bin/claude');
    expect(call.args).toContain('dontAsk');
    expect(call.timeoutMs).toBe(60 * 60 * 1000);
    expect(call.env.PATH.split(path.delimiter)[0]).toBe('/usr/local/bin');
    expect(call.cwd).toMatch(/[\\/]/);
  });

  it('a mapped server that is not connected fails that source and notifies once', async () => {
    const d = deps({ spawnClaude: vi.fn(async () => ({ code: 0, stdout: stream({ driveStatus: 'failed' }), timedOut: false })) });
    const res = await runScheduled(d);
    expect(res.status).toBe('failed');
    expect(res.per_source['claude.ai Google Drive']).toMatchObject({ status: 'failed', error: 'needs-auth' });
    expect(d.notify).toHaveBeenCalledTimes(1);
    expect(await unacked()).toHaveLength(1);
  });

  it('a mapped server absent from the init event also counts as needs-auth', async () => {
    await writeState('headless.json', { ...headless, mapped_servers: ['github'] });
    const res = await runScheduled(deps());
    expect(res.per_source.github).toMatchObject({ status: 'failed', error: 'needs-auth' });
  });

  it('keeps what the agent reported for a connected server', async () => {
    const d = deps({
      spawnClaude: vi.fn(async () => {
        const { source } = await import('../../scripts/lib/runs-log.mjs');
        await source('current', 'claude.ai Google Drive', { status: 'ok', new: 5 });
        return { code: 0, stdout: stream(), timedOut: false };
      }),
    });
    const res = await runScheduled(d);
    expect(res.per_source['claude.ai Google Drive']).toMatchObject({ status: 'ok', new: 5 });
  });

  it('fails and notifies when claude times out, still releasing the lock', async () => {
    const d = deps({ spawnClaude: vi.fn(async () => ({ code: null, stdout: '', timedOut: true })) });
    const res = await runScheduled(d);
    expect(res.status).toBe('failed');
    expect(d.notify).toHaveBeenCalledTimes(1);
    await (await acquire()).release();
  });

  it('fails when the claude process throws, still releasing the lock', async () => {
    const d = deps({ spawnClaude: vi.fn(async () => { throw new Error('ENOENT'); }) });
    const res = await runScheduled(d);
    expect(res.status).toBe('failed');
    expect(res.per_source.claude.error).toMatch(/ENOENT/);
    await (await acquire()).release();
  });

  it('fails when validate fails', async () => {
    const d = deps({ spawnValidate: vi.fn(async () => ({ code: 1, stdout: JSON.stringify({ ok: false, errors: [{ path: 'x', problems: ['bad'] }] }) })) });
    const res = await runScheduled(d);
    expect(res.status).toBe('failed');
    expect(res.per_source.validate.status).toBe('failed');
    expect(d.notify).toHaveBeenCalledTimes(1);
  });

  it('fails when a file outside inbox/state/evidence changed', async () => {
    const d = deps({
      spawnClaude: vi.fn(async () => {
        await fs.mkdir(path.join(home, 'output'), { recursive: true });
        await fs.writeFile(path.join(home, 'output', 'sneaky.md'), 'x');
        return { code: 0, stdout: stream(), timedOut: false };
      }),
    });
    const res = await runScheduled(d);
    expect(res.status).toBe('failed');
    expect(res.per_source.guard.error).toContain('output/sneaky.md');
  });

  it('exits quietly, logging skipped: locked, when the lock is held', async () => {
    const held = await acquire();
    const d = deps();
    const res = await runScheduled(d);
    expect(res.status).toBe('skipped');
    expect(d.spawnClaude).not.toHaveBeenCalled();
    expect(d.notify).not.toHaveBeenCalled();
    const [run] = await list(1);
    expect(run.skipped).toBe('locked');
    expect(await unacked()).toEqual([]);
    await held.release();
  });

  it('throws NotSetUpError and leaves no run when headless.json is missing', async () => {
    await fs.rm(state('headless.json'));
    await expect(runScheduled(deps())).rejects.toThrow(/not set up/);
    expect(await list(5)).toEqual([]);
  });
});

describe('missed runs', () => {
  it('a start at 02:10 is not late and collects', async () => {
    const d = deps({ now: () => at(2, 10) });
    const res = await runScheduled(d);
    expect(res.status).toBe('ok');
    const [run] = await list(1);
    expect(run.missed).toBeUndefined();
  });

  it('08:15 with notify: no claude, missed notified, notify called, listed by unacked', async () => {
    const d = deps({ now: () => at(8, 15) });
    const res = await runScheduled(d);
    expect(res.status).toBe('missed');
    expect(d.spawnClaude).not.toHaveBeenCalled();
    expect(d.notify).toHaveBeenCalledTimes(1);
    expect(d.notify.mock.calls[0][1]).toBe('bragstash missed the 02:00 collection; run /bragstash:collect when convenient');
    const [run] = await list(1);
    expect(run.missed).toEqual({ scheduled_for: at(2).toISOString(), action: 'notified' });
    expect(run.finished).toBeTruthy();
    expect((await unacked()).map((r) => r.run_id)).toEqual([run.run_id]);
    await (await acquire()).release();
  });

  it('08:15 with catch-up: claude spawned, missed caught-up', async () => {
    await writeState('schedule.json', { cadence: 'daily', at: '02:00', on_missed: 'catch-up', last_slot_handled: null });
    const d = deps({ now: () => at(8, 15) });
    const res = await runScheduled(d);
    expect(res.status).toBe('ok');
    expect(d.spawnClaude).toHaveBeenCalledTimes(1);
    const [run] = await list(1);
    expect(run.missed).toEqual({ scheduled_for: at(2).toISOString(), action: 'caught-up' });
    expect(await unacked()).toEqual([]);
  });

  it('a second wake the same morning (same slot) exits without a new run', async () => {
    await runScheduled(deps({ now: () => at(8, 15) }));
    const d = deps({ now: () => at(8, 40) });
    const res = await runScheduled(d);
    expect(res.status).toBe('already-handled');
    expect(d.spawnClaude).not.toHaveBeenCalled();
    expect(d.notify).not.toHaveBeenCalled();
    expect(await list(10)).toHaveLength(1);
    expect((await readState('schedule.json')).last_slot_handled).toBe(at(2).toISOString());
  });

  it('no on_missed in schedule.json behaves as notify', async () => {
    await writeState('schedule.json', { cadence: 'daily', at: '02:00', last_slot_handled: null });
    const d = deps({ now: () => at(8, 15) });
    expect((await runScheduled(d)).status).toBe('missed');
    expect(d.spawnClaude).not.toHaveBeenCalled();
  });

  it('records last_slot_handled for a normal run', async () => {
    await runScheduled(deps({ now: () => at(2, 5) }));
    expect((await readState('schedule.json')).last_slot_handled).toBe(at(2).toISOString());
  });
});
