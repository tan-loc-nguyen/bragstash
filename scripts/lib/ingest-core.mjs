import fs from 'node:fs/promises';
import { basename } from 'node:path';
import { dataPath } from './paths.mjs';
import { readJson, writeJsonAtomic } from './fsx.mjs';
import { validateBatch, validateRecord, validateUpdate, withDefaults } from './schema.mjs';
import { fileNameForId } from './ids.mjs';
import { loadRubric, loadProfile } from './config.mjs';
import { readRecord, listRecords } from './evidence-read.mjs';
import { scanText } from './secrets.mjs';
import { mergeRecord, applyUpdate } from './merge.mjs';
import { applyRules } from './tag-rules.mjs';
import { loadCursors, saveCursors, withCursorLock, advance, advanceCovered, isContiguous, extendFrom, isOlderWindow } from './cursors.mjs';
import { writeRecord } from './evidence-write.mjs';

const union = (a = [], b = []) => [...new Set([...a, ...b])];

// Scans every string anywhere in a value (ids, scope, praise, arrays, ...) and returns a redacted copy.
async function redactDeep(value, scan, acc) {
  if (typeof value === 'string') {
    const res = await scan(value);
    acc.findings += res.findings.length;
    for (const f of res.findings) acc.rules.add(f.rule);
    if (res.unredactable) acc.unredactable = true;
    return res.redacted;
  }
  if (Array.isArray(value)) {
    const out = [];
    for (const v of value) out.push(await redactDeep(v, scan, acc));
    return out;
  }
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = await redactDeep(v, scan, acc);
    return out;
  }
  return value;
}

const newAcc = () => ({ findings: 0, rules: new Set(), unredactable: false });

// Last line of defence: deep-scan every string in the summary before it is printed or stored.
async function scrubSummary(value, scan) {
  if (typeof value === 'string') {
    const res = await scan(value);
    if (res.unredactable) return `[REDACTED:${res.findings[0]?.rule ?? 'unredactable'}]`;
    return res.redacted;
  }
  if (Array.isArray(value)) return Promise.all(value.map((v) => scrubSummary(v, scan)));
  if (value && typeof value === 'object') {
    return Object.fromEntries(await Promise.all(Object.entries(value).map(async ([k, v]) => [k, await scrubSummary(v, scan)])));
  }
  return value;
}

const IDENTITY = ['id', 'scope', 'url'];
const FUTURE_SLACK_MS = 5 * 60 * 1000;
const isManualBatch = (b) => b.source === 'manual' || (b.op === 'records' && b.records.length > 0 && b.records.every((r) => r?.kind === 'past-review'));

// Metadata only: no text field of the record ever reaches the quarantine folder.
// Identity fields that hit the scanner are written as [REDACTED:<rule>].
async function quarantine(raw, acc, scan, now, reason) {
  const meta = { source: raw.source };
  for (const f of IDENTITY) {
    const a = newAcc();
    const v = typeof raw[f] === 'string' ? await redactDeep(raw[f], scan, a) : '';
    meta[f] = a.findings || a.unredactable ? `[REDACTED:${[...a.rules][0] ?? 'unredactable'}]` : v;
  }
  await writeJsonAtomic(dataPath('inbox', 'quarantine', fileNameForId(raw.id)), {
    id: meta.id,
    source: meta.source,
    scope: meta.scope,
    url: meta.url,
    rules: [...acc.rules],
    reason,
    quarantined_at: now().toISOString(),
  });
  return meta.id; // the id that is safe to list in summaries
}

function tagRecord(record, rubric) {
  const out = withDefaults(record);
  out.dimension_origin = { rule: [], ai: [], manual: [], ...out.dimension_origin };
  const claimed = out.dimensions.filter((d) => !ORIGINS_ALL(out).has(d));
  out.dimension_origin.ai = union(out.dimension_origin.ai, claimed);
  const byRule = applyRules(out, rubric);
  out.dimensions = union(out.dimensions, byRule);
  out.dimension_origin.rule = union(out.dimension_origin.rule, byRule);
  return out;
}
const ORIGINS_ALL = (r) => new Set([...r.dimension_origin.rule, ...r.dimension_origin.ai, ...r.dimension_origin.manual]);

async function ingestRecords(batch, rubric, scan, now, out) {
  const known = new Set(rubric.dimensions.map((d) => d.id));
  let maxUpdated = null;
  let minRejected = null;
  let blocked = false;

  for (const [index, raw] of batch.records.entries()) {
    const id = raw && typeof raw === 'object' ? raw.id ?? null : null;
    const errors = [...validateRecord(raw).errors];
    if (!errors.length) {
      if (raw.source !== batch.source) errors.push('source does not match the batch source');
      raw.dimensions.forEach((d, i) => { if (!known.has(d)) errors.push(`dimensions[${i}] is not in the rubric`); });
    }
    if (errors.length) {
      out.rejected.push({ index, id, errors });
      const t = Date.parse(raw?.updated_at);
      if (Number.isNaN(t)) blocked = true;
      else if (minRejected === null || t < minRejected) minRejected = t;
      continue;
    }

    // A hit in an identity field would change the record's identity (dedup, filename), so quarantine it.
    const idAcc = newAcc();
    for (const f of IDENTITY) await redactDeep(raw[f], scan, idAcc);
    if (idAcc.findings || idAcc.unredactable) {
      out.quarantined.push(await quarantine(raw, idAcc, scan, now, 'secret in identity field'));
      continue;
    }

    const acc = newAcc();
    const record = await redactDeep(raw, scan, acc);
    if (acc.unredactable) {
      await quarantine(raw, acc, scan, now, 'unredactable secret');
      out.quarantined.push(raw.id);
      continue;
    }
    record.redactions = acc.findings;
    out.redactions += acc.findings;

    const { record: merged, change } = mergeRecord(await readRecord(record.id), tagRecord(record, rubric));
    if (change !== 'unchanged') await writeRecord(merged);
    out[change] += 1;
    if (!maxUpdated || Date.parse(record.updated_at) > Date.parse(maxUpdated)) maxUpdated = record.updated_at;
  }
  if (blocked) return { maxUpdated: null, cap: null, blocked: true };
  // Never skip past a rejected record: stop 1 ms before the oldest one so it is fetched again.
  const cap = minRejected !== null ? minRejected - 1 : null;
  if (cap !== null && maxUpdated && Date.parse(maxUpdated) >= minRejected) maxUpdated = new Date(cap).toISOString();
  return { maxUpdated, cap, blocked: false };
}

async function ingestUpdates(batch, rubric, scan, now, out) {
  const known = new Set(rubric.dimensions.map((d) => d.id));
  for (const [index, u] of batch.updates.entries()) {
    const errors = [...validateUpdate(u).errors];
    if (!errors.length) {
      u.dimensions_add.forEach((d, i) => { if (!known.has(d)) errors.push(`dimensions_add[${i}] is not in the rubric`); });
      if (!(await readRecord(u.id))) errors.push('id does not match a stored record');
    }
    if (errors.length) {
      out.rejected.push({ index, id: u?.id ?? null, errors });
      continue;
    }
    const existing = await readRecord(u.id);
    let update = u;
    let found = 0;
    if (typeof u.impact === 'string') {
      const acc = newAcc();
      const impact = await redactDeep(u.impact, scan, acc);
      if (acc.unredactable) {
        await quarantine(existing, acc, scan, now, 'unredactable secret');
        out.quarantined.push(u.id);
        continue;
      }
      update = { ...u, impact };
      found = acc.findings;
    }
    const next = applyUpdate(existing, update);
    if (found) {
      next.redactions = (next.redactions ?? 0) + found;
      out.redactions += found;
    }
    if (JSON.stringify(next) === JSON.stringify(withDefaults(existing))) out.unchanged += 1;
    else {
      await writeRecord(next);
      out.updated += 1;
    }
  }
}

export async function ingestBatch(batchPath, { scan = scanText, now = () => new Date() } = {}) {
  const rubric = await loadRubric(); // not set up -> NotSetUpError before anything is touched
  const batch = await readJson(batchPath);
  const check = validateBatch(batch);
  if (!check.ok) throw new Error(`invalid batch ${basename(batchPath)}: ${check.errors.join('; ')}`);

  const out = {
    batch: basename(batchPath), op: batch.op, source: batch.source, scope: batch.scope,
    new: 0, updated: 0, unchanged: 0, rejected: [], redactions: 0, quarantined: [],
    cursor: { advanced: false, high_watermark: null },
  };

  let res = { maxUpdated: null, cap: null, blocked: false };
  if (batch.op === 'records') res = await ingestRecords(batch, rubric, scan, now, out);
  else await ingestUpdates(batch, rubric, scan, now, out);

  const key = `${batch.source}|${batch.scope}`;
  const nowMs = now().getTime();
  // Manual log entries and imported past reviews have no fetch window: they never touch a cursor.
  if (isManualBatch(batch)) {
    out.cursor = { advanced: false, applicable: false };
  } else {
    // Parallel collectors share cursors.json: load, decide and save only this batch's key under one lock.
    await withCursorLock(async () => {
      let cursors = await loadCursors();
      const before = cursors[key]?.high_watermark ?? null;
      const save = async (next) => {
        if (next === cursors) return;
        await saveCursors(next);
        cursors = next;
        out.cursor.advanced = true;
      };
      const older = batch.op === 'records' && isOlderWindow(cursors[key], batch.window.from);
      if (older) out.cursor.older = true;
      // Only a contiguous, complete records batch may move the cursor. A window that starts after the covered
      // range would hide the unfetched range for good, so it advances nothing.
      if (batch.complete && batch.op === 'records' && !res.blocked) {
        const to = Date.parse(batch.window.to);
        if (to > nowMs + FUTURE_SLACK_MS) {
          // A guessed or wrong clock: coverage must never run ahead of the real time.
          out.cursor.future_window = true;
        } else if (older) {
          // Older history (collect_from moved earlier), fetched newest window first: it extends coverage back only when it reaches covered_from,
          // and with every record accepted. It never moves covered_to or the high watermark, so an old item that was
          // edited recently cannot push the forward cursor past newer work.
          if (to < Date.parse(cursors[key].covered_from)) out.cursor.gap = true;
          else if (out.rejected.length === 0) await save(extendFrom(cursors, batch.source, batch.scope, batch.window.from));
        } else {
          const collectFrom = (await loadProfile()).collect_from;
          if (!isContiguous(cursors[key], batch.window.from, collectFrom)) {
            out.cursor.gap = true;
          } else {
            const fresh = !cursors[key]?.covered_to && !cursors[key]?.high_watermark;
            const coveredTo = new Date(Math.min(to, nowMs, res.cap ?? Infinity)).toISOString();
            let next = advanceCovered(cursors, batch.source, batch.scope, coveredTo);
            next = advance(next, batch.source, batch.scope, res.maxUpdated);
            if (fresh) next = extendFrom(next, batch.source, batch.scope, batch.window.from); // where coverage starts
            await save(next);
          }
        }
      }
      out.cursor.high_watermark = cursors[key]?.high_watermark ?? before;
      out.cursor.covered_to = cursors[key]?.covered_to ?? null;
      out.cursor.covered_from = cursors[key]?.covered_from ?? null;
    });
  }

  // Keep only the summary: the original batch may hold unredacted text and raw fields of rejected records.
  const safe = await scrubSummary(out, scan);
  const stamp = now().toISOString().replaceAll(':', '-');
  await writeJsonAtomic(dataPath('inbox', 'done', `${basename(batchPath, '.json')}.${stamp}.json`), safe);
  await fs.rm(batchPath);
  return safe;
}

// Re-applies the rubric rules to every stored record. Only ever adds dimensions.
export async function retagAll() {
  const rubric = await loadRubric();
  let retagged = 0;
  for (const record of await listRecords()) {
    const next = tagRecord(record, rubric);
    const { record: merged, change } = mergeRecord(record, next);
    if (change === 'unchanged') continue;
    await writeRecord(merged);
    retagged += 1;
  }
  return { retagged };
}
