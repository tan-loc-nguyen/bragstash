import { describe, it, expect, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import { spawnClaude } from '../../scripts/run-scheduled.mjs';

function fakeChild(pid = 4242) {
  const child = new EventEmitter();
  child.pid = pid;
  child.stdout = Object.assign(new EventEmitter(), { destroy: vi.fn() });
  child.stderr = Object.assign(new EventEmitter(), { destroy: vi.fn() });
  child.kill = vi.fn();
  return child;
}
const args = { cmd: 'claude', args: [], cwd: '/', env: {}, timeoutMs: 20 };

describe('F6 spawnClaude cannot hang', () => {
  it('on timeout, kills the process group, destroys stdio and resolves although stdout never closes', async () => {
    const child = fakeChild();
    const spawnFn = vi.fn(() => child);
    const killProc = vi.fn();
    const res = await spawnClaude(args, { spawnFn, killProc, platform: 'linux' });
    expect(res).toMatchObject({ timedOut: true });
    expect(spawnFn.mock.calls[0][2].detached).toBe(true);
    expect(killProc).toHaveBeenCalledWith(-4242, 'SIGKILL');
    expect(child.stdout.destroy).toHaveBeenCalled();
  });
  it('falls back to killing the child if the group kill throws', async () => {
    const child = fakeChild();
    const killProc = vi.fn(() => { throw new Error('ESRCH'); });
    const res = await spawnClaude(args, { spawnFn: () => child, killProc, platform: 'linux' });
    expect(res.timedOut).toBe(true);
    expect(child.kill).toHaveBeenCalledWith('SIGKILL');
  });
  it('on Windows uses taskkill /T /F through the allowed execFile', async () => {
    const child = fakeChild(777);
    const execFileFn = vi.fn();
    const spawnFn = vi.fn(() => child);
    await spawnClaude(args, { spawnFn, execFileFn, platform: 'win32' });
    expect(execFileFn.mock.calls[0].slice(0, 2)).toEqual(['taskkill', ['/pid', '777', '/T', '/F']]);
    expect(spawnFn.mock.calls[0][2].detached).toBe(false);
  });
  it('resolves on exit even when close never fires, keeping the output', async () => {
    const child = fakeChild();
    const p = spawnClaude({ ...args, timeoutMs: 5000 }, { spawnFn: () => child, platform: 'linux', exitGraceMs: 10 });
    child.stdout.emit('data', Buffer.from('hello'));
    child.emit('exit', 0);
    expect(await p).toEqual({ code: 0, stdout: 'hello', timedOut: false });
  });
  it('a close after exit does not resolve twice or lose data', async () => {
    const child = fakeChild();
    const p = spawnClaude({ ...args, timeoutMs: 5000 }, { spawnFn: () => child, platform: 'linux', exitGraceMs: 1000 });
    child.emit('exit', 0);
    child.stdout.emit('data', Buffer.from('tail'));
    child.emit('close', 0);
    child.emit('close', 0);
    expect(await p).toEqual({ code: 0, stdout: 'tail', timedOut: false });
  });
  it('rejects when the process cannot start', async () => {
    const child = fakeChild();
    const p = spawnClaude({ ...args, timeoutMs: 5000 }, { spawnFn: () => child, platform: 'linux' });
    child.emit('error', new Error('ENOENT'));
    await expect(p).rejects.toThrow('ENOENT');
  });
});
