import fs from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { dataPath } from './paths.mjs';
import { appendJsonl } from './fsx.mjs';
import { acquire, release } from './lock.mjs';
import { UsageError } from './cli.mjs';

// runs.log is an append-only event log, so parallel `runs source` calls cannot lose each other's
// updates. Events (`event`: begin|skipped|source|missed|end|discard|ack) are folded into run objects on read.
const logFile = () => dataPath('state', 'runs.log');

async function readEvents() {
  let text;
  try {
    text = await fs.readFile(logFile(), 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }
  const events = [];
  for (const line of text.replace(/^﻿/, '').split(/\r?\n/)) {
    if (!line.trim()) continue;
    try { events.push(JSON.parse(line)); } catch { /* skip a corrupt line */ }
  }
  return events;
}

function fold(events) {
  const runs = new Map();
  for (const ev of events) {
    const run = runs.get(ev.run_id);
    switch (ev.event) {
      case 'begin':
      case 'skipped': runs.set(ev.run.run_id, { ...ev.run }); break;
      case 'source': if (run) run.per_source[ev.name] = { ...run.per_source[ev.name], ...ev.fields }; break;
      case 'missed': if (run) run.missed = ev.missed; break;
      case 'end': if (run) run.finished ??= ev.finished; break;
      case 'discard': runs.delete(ev.run_id); break;
      case 'ack': for (const id of ev.run_ids) if (runs.has(id)) runs.get(id).acknowledged = true; break;
      default: break;
    }
  }
  return [...runs.values()];
}

const readRuns = async () => fold(await readEvents());
const append = (event) => appendJsonl(logFile(), event);
const stampOf = (now) => now.toISOString().replace(/[-:.]/g, '').replace(/\d{3}Z$/, 'Z');
const newId = (now) => `${stampOf(now)}-${randomBytes(2).toString('hex')}`;

export const isFailure = (r) => Object.values(r.per_source ?? {}).some((s) => s.status === 'failed') || r.missed?.action === 'notified';

async function resolve(runs, runId) {
  const run = runId === 'current' ? [...runs].reverse().find((r) => !r.finished && !r.skipped) : runs.find((r) => r.run_id === runId);
  if (!run) throw new Error(runId === 'current' ? 'no open run' : `no such run: ${runId}`);
  return run;
}

// Acquires the collect lock (throws LockedError) and opens a run.
export async function begin(mode, { now = new Date() } = {}) {
  if (mode !== 'interactive' && mode !== 'scheduled') throw new UsageError('--mode must be interactive or scheduled');
  const run_id = newId(now);
  const lock = await acquire({ now, runId: run_id });
  try {
    await append({ event: 'begin', run: { run_id, mode, started: now.toISOString(), finished: null, per_source: {}, acknowledged: false } });
    return { run_id };
  } catch (err) {
    await lock.release();
    throw err;
  }
}

export async function source(runId, name, fields) {
  const run = await resolve(await readRuns(), runId);
  await append({ event: 'source', run_id: run.run_id, name, fields });
  return readRuns().then((rs) => rs.find((r) => r.run_id === run.run_id));
}

export async function markMissed(runId, missed) {
  await resolve(await readRuns(), runId);
  await append({ event: 'missed', run_id: runId, missed });
}

// Closes the run and releases the lock, but only if the lock belongs to this run.
export async function end(runId, { now = new Date() } = {}) {
  await resolve(await readRuns(), runId); // an unknown id touches nothing
  await append({ event: 'end', run_id: runId, finished: now.toISOString() });
  await release({ runId });
  return (await readRuns()).find((r) => r.run_id === runId);
}

// Removes a run that turned out to have nothing to do, and releases its lock.
export async function discard(runId) {
  try {
    await append({ event: 'discard', run_id: runId });
  } finally {
    await release({ runId });
  }
}

// A run that never started because the lock was held. Needs no lock, and nothing to acknowledge.
export async function logSkipped(reason, { now = new Date() } = {}) {
  const run_id = newId(now);
  await append({ event: 'skipped', run: { run_id, mode: 'scheduled', started: now.toISOString(), finished: now.toISOString(), skipped: reason, per_source: {}, acknowledged: true } });
  return { run_id };
}

export async function list(n = 10) {
  const runs = await readRuns();
  return n > 0 ? runs.slice(-n) : runs;
}

export async function unacked() {
  return (await readRuns()).filter((r) => !r.acknowledged && isFailure(r));
}

export async function ack() {
  const ids = (await unacked()).map((r) => r.run_id);
  if (ids.length) await append({ event: 'ack', run_ids: ids });
  return { acked: ids.length };
}
