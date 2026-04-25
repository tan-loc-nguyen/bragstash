import { describe, it, expect, vi } from 'vitest';
import { notify, notifyCommand } from '../../scripts/lib/notify.mjs';

describe('notify', () => {
  it('uses osascript on macOS with the text passed as arguments', () => {
    const c = notifyCommand('darwin', 'T "x"', 'M');
    expect(c.cmd).toBe('osascript');
    expect(c.args).toContain('T "x"');
    expect(c.args).toContain('M');
  });
  it('uses notify-send on Linux and PowerShell on Windows', () => {
    expect(notifyCommand('linux', 'T', 'M')).toMatchObject({ cmd: 'notify-send', args: ['T', 'M'] });
    const w = notifyCommand('win32', 'T', 'M');
    expect(w.cmd).toBe('powershell');
    expect(w.env).toMatchObject({ BRAGSTASH_NOTIFY_TITLE: 'T', BRAGSTASH_NOTIFY_MESSAGE: 'M' });
  });
  it('never throws, even when the command is missing', async () => {
    const exec = vi.fn(async () => { throw Object.assign(new Error('x'), { code: 'ENOENT' }); });
    await expect(notify('T', 'M', { platform: 'linux', exec })).resolves.toBeUndefined();
    expect(exec).toHaveBeenCalledTimes(1);
  });
});
