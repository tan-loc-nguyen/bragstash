import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { begin, source, end, list, unacked, ack } from '../../scripts/lib/runs-log.mjs';
import { LockedError } from '../../scripts/lib/lock.mjs';
import { main } from '../../scripts/runs.mjs';
import { UsageError } from '../../scripts/lib/cli.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { tmpHome, cleanup } from './helpers.mjs';

let home;
beforeEach(async () => { home = await tmpHome(); });
afterEach(async () => { process.exitCode = undefined; await cleanup(home); });

describe('runs log', () => {
  it('begin -> source -> end -> unacked shows the failed source -> ack -> empty', async () => {
    const { run_id } = await begin('scheduled');
    await source(run_id, 'github', { status: 'ok', new: 3, updated: 1, redactions: 0, quarantined: 0 });
    await source(run_id, 'slack', { status: 'failed', error: 'needs-auth' });
    const run = await end(run_id);
    expect(run.finished).toBeTruthy();
    const bad = await unacked();
    expect(bad).toHaveLength(1);
    expect(bad[0].per_source.slack).toMatchObject({ status: 'failed', error: 'needs-auth' });
    expect(await ack()).toEqual({ acked: 1 });
    expect(await unacked()).toEqual([]);
    expect(await list(10)).toHaveLength(1);
  });
  it('a clean run is never unacked', async () => {
    const { run_id } = await begin('interactive');
    await source(run_id, 'github', { status: 'ok' });
    await end(run_id);
    expect(await unacked()).toEqual([]);
  });
  it('a second begin while one is open throws LockedError', async () => {
    const first = await begin('interactive');
    await expect(begin('scheduled')).rejects.toBeInstanceOf(LockedError);
    await end(first.run_id);
    await end((await begin('scheduled')).run_id);
  });
  it('source current attaches to the open run', async () => {
    const { run_id } = await begin('scheduled');
    await source('current', 'github', { status: 'partial', new: 2 });
    const [run] = await list(1);
    expect(run.run_id).toBe(run_id);
    expect(run.per_source.github).toMatchObject({ status: 'partial', new: 2 });
    await end(run_id);
  });
  it('source current with no open run fails', async () => {
    await expect(source('current', 'github', { status: 'ok' })).rejects.toThrow(/no open run/);
  });
  it('list returns the last n', async () => {
    for (let i = 0; i < 3; i++) await end((await begin('interactive')).run_id);
    expect(await list(2)).toHaveLength(2);
  });
});

describe('lock ownership and concurrency', () => {
  it('begin stores the run_id in the lock', async () => {
    const { run_id } = await begin('scheduled');
    const held = JSON.parse(await fs.readFile(path.join(home, 'state', 'collect.lock'), 'utf8'));
    expect(held.run_id).toBe(run_id);
  });
  it('end with an unknown id leaves another run lock in place', async () => {
    const a = await begin('interactive');
    await expect(end('bogus-id')).rejects.toThrow(/no such run/);
    await expect(begin('scheduled')).rejects.toBeInstanceOf(LockedError);
    await end(a.run_id);
  });
  it('ending an already finished run does not release a newer run lock', async () => {
    const a = await begin('interactive');
    await end(a.run_id);
    const b = await begin('interactive');
    await end(a.run_id);
    await expect(begin('scheduled')).rejects.toBeInstanceOf(LockedError);
    await end(b.run_id);
  });
  it('5 concurrent source calls all land', async () => {
    const { run_id } = await begin('scheduled');
    const names = ['a', 'b', 'c', 'd', 'e'];
    await Promise.all(names.map((n) => source('current', n, { status: 'ok', new: 1 })));
    const [run] = await list(1);
    expect(Object.keys(run.per_source).sort()).toEqual(names);
    await end(run_id);
  });
  it('ack is folded and survives later events', async () => {
    const { run_id } = await begin('scheduled');
    await source(run_id, 'x', { status: 'failed' });
    await end(run_id);
    await ack();
    expect(await unacked()).toEqual([]);
    expect((await list(1))[0].acknowledged).toBe(true);
  });
});

describe('runs CLI main', () => {
  it('begin twice: second returns locked:true with held_by and exit 1', async () => {
    const a = await main(['begin', '--mode', 'interactive']);
    expect(a.run_id).toBeTruthy();
    const b = await main(['begin', '--mode', 'scheduled']);
    expect(b).toMatchObject({ locked: true });
    expect(b.held_by.pid).toBe(process.pid);
    expect(process.exitCode).toBe(1);
  });
  it('source parses numeric flags and end releases the lock', async () => {
    const { run_id } = await main(['begin', '--mode', 'scheduled']);
    expect(await main(['source', 'current', 'github', '--status', 'ok', '--new', '4', '--updated', '2'])).toEqual({ ok: true });
    const { run } = await main(['end', run_id]);
    expect(run.per_source.github).toMatchObject({ status: 'ok', new: 4, updated: 2 });
    expect((await main(['begin', '--mode', 'interactive'])).run_id).toBeTruthy();
  });
  it('bad usage throws UsageError', async () => {
    await expect(main(['begin', '--mode', 'weird'])).rejects.toBeInstanceOf(UsageError);
    await expect(main(['source', 'current', 'github', '--status', 'great'])).rejects.toBeInstanceOf(UsageError);
    await expect(main(['nope'])).rejects.toBeInstanceOf(UsageError);
  });
});
