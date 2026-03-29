import { basename } from 'node:path';
import { dataPath } from './paths.mjs';
import { readJson, writeJsonAtomic, moveFile } from './fsx.mjs';
import { validateBatch, validateRecord, validateUpdate, withDefaults } from './schema.mjs';
import { fileNameForId } from './ids.mjs';
import { loadRubric } from './config.mjs';
import { readRecord, listRecords } from './evidence-read.mjs';
import { scanText } from './secrets.mjs';
import { mergeRecord, applyUpdate } from './merge.mjs';
import { applyRules } from './tag-rules.mjs';
import { loadCursors, saveCursors, advance } from './cursors.mjs';
import { writeRecord } from './evidence-write.mjs';

const union = (a = [], b = []) => [...new Set([...a, ...b])];

// Every string in a record that could carry a secret, as [get, set] pairs.
function textSlots(r) {
  const slots = [];
  for (const f of ['title', 'url', 'summary', 'impact']) if (typeof r[f] === 'string') slots.push([() => r[f], (v) => { r[f] = v; }]);
  if (r.praise) for (const f of ['from', 'quote']) if (typeof r.praise[f] === 'string') slots.push([() => r.praise[f], (v) => { r.praise[f] = v; }]);
  for (const f of ['related_keys', 'participants']) (r[f] ?? []).forEach((_, i) => slots.push([() => r[f][i], (v) => { r[f][i] = v; }]));
  return slots;
}

// Redacts in place. Returns {findings, unredactable}.
async function redact(record, scan) {
  let findings = 0;
  let unredactable = false;
  for (const [get, set] of textSlots(record)) {
    const res = await scan(get());
    findings += res.findings.length;
    if (res.unredactable) unredactable = true;
    set(res.redacted);
  }
  return { findings, unredactable };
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

async function ingestRecords(batch, rubric, scan, out) {
  const known = new Set(rubric.dimensions.map((d) => d.id));
  let maxUpdated = null;

  for (const [index, raw] of batch.records.entries()) {
    const id = raw && typeof raw === 'object' ? raw.id ?? null : null;
    const errors = [...validateRecord(raw).errors];
    if (!errors.length) {
      if (raw.source !== batch.source) errors.push(`record source "${raw.source}" does not match batch source "${batch.source}"`);
      for (const d of raw.dimensions) if (!known.has(d)) errors.push(`dimension not in rubric: ${d}`);
    }
    if (errors.length) {
      out.rejected.push({ index, id, errors });
      continue;
    }

    const record = structuredClone(raw);
    const { findings, unredactable } = await redact(record, scan);
    if (unredactable) {
      await writeJsonAtomic(dataPath('inbox', 'quarantine', fileNameForId(record.id)), record);
      out.quarantined.push(record.id);
      continue;
    }
    record.redactions = findings;
    out.redactions += findings;

    const { record: merged, change } = mergeRecord(await readRecord(record.id), tagRecord(record, rubric));
    if (change !== 'unchanged') await writeRecord(merged);
    out[change] += 1;
    if (!maxUpdated || Date.parse(record.updated_at) > Date.parse(maxUpdated)) maxUpdated = record.updated_at;
  }
  return maxUpdated;
}

async function ingestUpdates(batch, rubric, out) {
  const known = new Set(rubric.dimensions.map((d) => d.id));
  for (const [index, u] of batch.updates.entries()) {
    const errors = [...validateUpdate(u).errors];
    if (!errors.length) {
      for (const d of u.dimensions_add) if (!known.has(d)) errors.push(`dimension not in rubric: ${d}`);
      if (!(await readRecord(u.id))) errors.push(`unknown record: ${u.id}`);
    }
    if (errors.length) {
      out.rejected.push({ index, id: u?.id ?? null, errors });
      continue;
    }
    const existing = await readRecord(u.id);
    const next = applyUpdate(existing, u);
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

  let maxUpdated = null;
  if (batch.op === 'records') maxUpdated = await ingestRecords(batch, rubric, scan, out);
  else await ingestUpdates(batch, rubric, out);

  let cursors = await loadCursors();
  const key = `${batch.source}|${batch.scope}`;
  const before = cursors[key]?.high_watermark ?? null;
  if (batch.complete && maxUpdated) {
    const next = advance(cursors, batch.source, batch.scope, maxUpdated);
    if (next !== cursors) {
      await saveCursors(next);
      cursors = next;
      out.cursor.advanced = true;
    }
  }
  out.cursor.high_watermark = cursors[key]?.high_watermark ?? before;

  await moveFile(batchPath, dataPath('inbox', 'done', basename(batchPath)));
  void now; // reserved for time-dependent behaviour; the cursor never uses "now"
  return out;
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
