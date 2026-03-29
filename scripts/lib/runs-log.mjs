import fs from 'node:fs/promises';
import { dirname, basename, join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { dataPath } from './paths.mjs';
import { appendJsonl } from './fsx.mjs';
import { acquire, release } from './lock.mjs';
import { UsageError } from './cli.mjs';

const logFile = () => dataPath('state', 'runs.log');

async function readAll() {
  let text;
  try {
    text = await fs.readFile(logFile(), 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }
  const runs = [];
  for (const line of text.replace(/^﻿/, '').split(/\r?\n/)) {
    if (!line.trim()) continue;
    try { runs.push(JSON.parse(line)); } catch { /* skip a corrupt line */ }
  }
  return runs;
}

async function writeAll(runs) {
  const file = logFile();
  const tmp = join(dirname(file), `.${basename(file)}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`);
  await fs.mkdir(dirname(file), { recursive: true });
  await fs.writeFile(tmp, runs.map((r) => JSON.stringify(r)).join('\n') + (runs.length ? '\n' : ''));
  try {
    await fs.rename(tmp, file);
  } catch (err) {
    await fs.rm(tmp, { force: true });
    throw err;
  }
}

async function update(runId, fn) {
  const runs = await readAll();
  const run = runId === 'current' ? [...runs].reverse().find((r) => !r.finished && !r.skipped) : runs.find((r) => r.run_id === runId);
  if (!run) throw new Error(runId === 'current' ? 'no open run' : `no such run: ${runId}`);
  fn(run);
  await writeAll(runs);
  return run;
}

export const isFailure = (r) => Object.values(r.per_source ?? {}).some((s) => s.status === 'failed') || r.missed?.action === 'notified';

// Acquires the collect lock (throws LockedError) and opens a run.
export async function begin(mode, { now = new Date() } = {}) {
  if (mode !== 'interactive' && mode !== 'scheduled') throw new UsageError('--mode must be interactive or scheduled');
  const lock = await acquire({ now });
  try {
    const stamp = now.toISOString().replace(/[-:.]/g, '').replace(/\d{3}Z$/, 'Z');
    const run_id = `${stamp}-${randomBytes(2).toString('hex')}`;
    await appendJsonl(logFile(), { run_id, mode, started: now.toISOString(), finished: null, per_source: {}, acknowledged: false });
    return { run_id };
  } catch (err) {
    await lock.release();
    throw err;
  }
}

export async function source(runId, name, fields) {
  return update(runId, (run) => { run.per_source[name] = { ...run.per_source[name], ...fields }; });
}

export async function markMissed(runId, missed) {
  return update(runId, (run) => { run.missed = missed; });
}

// Closes the run and releases the lock.
export async function end(runId, { now = new Date() } = {}) {
  try {
    return await update(runId, (run) => { run.finished ??= now.toISOString(); });
  } finally {
    await release();
  }
}

// Removes a run that turned out to have nothing to do, and releases the lock.
export async function discard(runId) {
  try {
    await writeAll((await readAll()).filter((r) => r.run_id !== runId));
  } finally {
    await release();
  }
}

// A run that never started because the lock was held. Needs no lock, and nothing to acknowledge.
export async function logSkipped(reason, { now = new Date() } = {}) {
  const run_id = `${now.toISOString().replace(/[-:.]/g, '').replace(/\d{3}Z$/, 'Z')}-${randomBytes(2).toString('hex')}`;
  await appendJsonl(logFile(), { run_id, mode: 'scheduled', started: now.toISOString(), finished: now.toISOString(), skipped: reason, per_source: {}, acknowledged: true });
  return { run_id };
}

export async function list(n = 10) {
  const runs = await readAll();
  return n > 0 ? runs.slice(-n) : runs;
}

export async function unacked() {
  return (await readAll()).filter((r) => !r.acknowledged && isFailure(r));
}

export async function ack() {
  const runs = await readAll();
  let acked = 0;
  for (const r of runs) {
    if (!r.acknowledged && isFailure(r)) { r.acknowledged = true; acked++; }
  }
  if (acked) await writeAll(runs);
  return { acked };
}
