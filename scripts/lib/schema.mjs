// The single source of truth for what may be stored. Changes go through the orchestrator.

export const KINDS = ['pr-authored', 'pr-reviewed', 'issue', 'doc', 'doc-comment', 'thread', 'praise', 'design', 'meeting', 'manual', 'past-review'];
export const ROLES = ['author', 'reviewer', 'contributor', 'mentioned', 'recipient'];
export const RAW_FIELDS = ['body', 'content', 'text', 'diff', 'patch', 'transcript', 'html', 'markdown'];
export const VOLUME_FIELDS = ['additions', 'deletions', 'files_changed', 'changed_files', 'lines', 'loc', 'comments_count', 'comment_count', 'commits_count', 'review_count'];
export const LIMITS = { summary: 400, impact: 400, praise_quote: 300, title: 300 };

const REQUIRED = ['id', 'source', 'scope', 'kind', 'role', 'title', 'url', 'date', 'updated_at', 'employer', 'summary', 'dimensions', 'collected_at', 'agent', 'connector'];
const OPTIONAL = ['impact', 'related_keys', 'participants', 'dimension_origin', 'praise', 'content_hash', 'redactions', 'locked'];
export const EVIDENCE_FIELDS = new Set([...REQUIRED, ...OPTIONAL]);

const KEBAB = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const SOURCE = /^[a-z][a-z0-9-]*$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isStr = (v) => typeof v === 'string';
const isStrArr = (v) => Array.isArray(v) && v.every(isStr);

function isDate(v) {
  if (!isStr(v) || !DATE.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(v);
}
function isTimestamp(v) {
  return isStr(v) && TIMESTAMP.test(v) && !Number.isNaN(Date.parse(v));
}
const result = (errors) => ({ ok: errors.length === 0, errors });

function nonEmptyStr(errors, obj, key, max, prefix = '') {
  const v = obj[key];
  if (!isStr(v) || v.trim() === '') errors.push(`${prefix}${key} must be a non-empty string`);
  else if (max && v.length > max) errors.push(`${prefix}${key} is ${v.length} chars, limit ${max}`);
}

export function validateRecord(r) {
  if (!isObj(r)) return result(['record must be an object']);
  const errors = [];

  // Only names from the constants are echoed; keys the caller supplied are reported by position.
  Object.keys(r).forEach((key, i) => {
    if (RAW_FIELDS.includes(key)) errors.push(`raw content field not allowed: ${key}`);
    else if (VOLUME_FIELDS.includes(key)) errors.push(`volume field not allowed: ${key}`);
    else if (!EVIDENCE_FIELDS.has(key)) errors.push(`unknown field at position ${i}`);
  });
  for (const key of REQUIRED) if (!(key in r)) errors.push(`missing required field: ${key}`);

  if ('id' in r) nonEmptyStr(errors, r, 'id');
  if ('source' in r) {
    if (!isStr(r.source) || !SOURCE.test(r.source)) errors.push('source must be lowercase letters, digits and dashes');
    else if (isStr(r.id) && !r.id.startsWith(`${r.source}:`)) errors.push('id must start with its source prefix');
  }
  if ('scope' in r) nonEmptyStr(errors, r, 'scope');
  if ('kind' in r && !KINDS.includes(r.kind)) errors.push(`kind must be one of: ${KINDS.join(', ')}`);
  if ('role' in r && !ROLES.includes(r.role)) errors.push(`role must be one of: ${ROLES.join(', ')}`);
  if ('title' in r) nonEmptyStr(errors, r, 'title', LIMITS.title);
  if ('url' in r) {
    if (!isStr(r.url)) errors.push('url must be a string');
    else if (r.url === '' && r.kind !== 'manual' && r.kind !== 'past-review') errors.push('url may be empty only for kind manual or past-review');
  }
  if ('date' in r && !isDate(r.date)) errors.push('date must be a valid YYYY-MM-DD');
  if ('updated_at' in r && !isTimestamp(r.updated_at)) errors.push('updated_at must be ISO 8601 with an offset or Z');
  if ('collected_at' in r && !isTimestamp(r.collected_at)) errors.push('collected_at must be ISO 8601 with an offset or Z');
  if ('employer' in r) nonEmptyStr(errors, r, 'employer');
  if ('summary' in r) nonEmptyStr(errors, r, 'summary', LIMITS.summary);
  if ('dimensions' in r && !isStrArr(r.dimensions)) errors.push('dimensions must be an array of strings');
  if ('agent' in r && r.agent !== 'claude-code') errors.push('agent must be "claude-code"');
  if ('connector' in r) nonEmptyStr(errors, r, 'connector');

  if ('impact' in r) {
    if (!isStr(r.impact)) errors.push('impact must be a string');
    else if (r.impact.length > LIMITS.impact) errors.push(`impact is ${r.impact.length} chars, limit ${LIMITS.impact}`);
  }
  for (const key of ['related_keys', 'participants']) {
    if (key in r && !isStrArr(r[key])) errors.push(`${key} must be an array of strings`);
  }
  if ('dimension_origin' in r) {
    const o = r.dimension_origin;
    if (!isObj(o)) errors.push('dimension_origin must be an object');
    else {
      Object.keys(o).forEach((k, i) => { if (!['rule', 'ai', 'manual'].includes(k)) errors.push(`dimension_origin has an unknown key at position ${i}`); });
      for (const k of ['rule', 'ai', 'manual']) if (k in o && !isStrArr(o[k])) errors.push(`dimension_origin.${k} must be an array of strings`);
    }
  }
  if ('content_hash' in r && !isStr(r.content_hash)) errors.push('content_hash must be a string');
  if ('redactions' in r && !(Number.isInteger(r.redactions) && r.redactions >= 0)) errors.push('redactions must be a non-negative integer');
  if ('locked' in r) {
    if (!isStrArr(r.locked)) errors.push('locked must be an array of strings');
    else r.locked.forEach((f, i) => { if (!EVIDENCE_FIELDS.has(f)) errors.push(`locked[${i}] names an unknown field`); });
  }

  if (r.kind === 'praise' && !('praise' in r)) errors.push('praise is required when kind is praise');
  else if ('praise' in r) {
    if (r.kind !== 'praise') errors.push('praise is allowed only when kind is praise');
    if (!isObj(r.praise)) errors.push('praise must be an object');
    else {
      Object.keys(r.praise).forEach((k, i) => { if (!['from', 'from_role', 'quote'].includes(k)) errors.push(`praise has an unknown key at position ${i}`); });
      for (const k of ['from', 'from_role']) if (!isStr(r.praise[k])) errors.push(`praise.${k} must be a string`);
      nonEmptyStr(errors, r.praise, 'quote', LIMITS.praise_quote, 'praise.');
    }
  }
  return result(errors);
}

// Fills the optional fields that default: arrays [], redactions 0, impact "".
export function withDefaults(r) {
  return {
    impact: '',
    related_keys: [],
    participants: [],
    dimension_origin: { rule: [], ai: [], manual: [] },
    locked: [],
    redactions: 0,
    ...r,
  };
}

// One entry of a batch with op "updates".
export function validateUpdate(u) {
  if (!isObj(u)) return result(['update must be an object']);
  const errors = [];
  Object.keys(u).forEach((key, i) => { if (!['id', 'origin', 'dimensions_add', 'impact'].includes(key)) errors.push(`unknown field at position ${i}`); });
  nonEmptyStr(errors, u, 'id');
  if (!['ai', 'manual'].includes(u.origin)) errors.push('origin must be "ai" or "manual"');
  if (!isStrArr(u.dimensions_add)) errors.push('dimensions_add must be an array of strings');
  if ('impact' in u) {
    if (!isStr(u.impact)) errors.push('impact must be a string');
    else if (u.impact.length > LIMITS.impact) errors.push(`impact is ${u.impact.length} chars, limit ${LIMITS.impact}`);
  }
  return result(errors);
}

// Validates the envelope only. Each record is validated on its own by ingest, so one bad
// record is reported in `rejected` without failing the batch. Updates are checked per entry here.
export function validateBatch(b) {
  if (!isObj(b)) return result(['batch must be an object']);
  const errors = [];
  if (!['records', 'updates'].includes(b.op)) errors.push('op must be "records" or "updates"');
  for (const k of ['source', 'scope', 'connector']) nonEmptyStr(errors, b, k);
  if (b.agent !== 'claude-code') errors.push('agent must be "claude-code"');
  if (typeof b.complete !== 'boolean') errors.push('complete must be a boolean');
  if (!isObj(b.window) || !isTimestamp(b.window.from) || !isTimestamp(b.window.to)) errors.push('window must be { from, to } ISO timestamps');
  if (b.op === 'records' && !Array.isArray(b.records)) errors.push('records must be an array when op is "records"');
  if (b.op === 'updates') {
    if (!Array.isArray(b.updates)) errors.push('updates must be an array when op is "updates"');
    else b.updates.forEach((u, i) => validateUpdate(u).errors.forEach((e) => errors.push(`updates[${i}]: ${e}`)));
  }
  return result(errors);
}

export function validateRubric(r) {
  if (!isObj(r)) return result(['rubric must be an object']);
  const errors = [];
  nonEmptyStr(errors, r, 'company');
  const levelsOk = isStrArr(r.levels) && r.levels.length > 0;
  if (!levelsOk) errors.push('levels must be a non-empty array of strings');
  if (!Array.isArray(r.dimensions) || r.dimensions.length === 0) errors.push('dimensions must be a non-empty array');
  else {
    const seen = new Set();
    r.dimensions.forEach((d, i) => {
      const p = `dimensions[${i}].`;
      if (!isObj(d)) return errors.push(`dimensions[${i}] must be an object`);
      if (!isStr(d.id) || !KEBAB.test(d.id)) errors.push(`${p}id must be kebab-case`);
      else if (seen.has(d.id)) errors.push(`${p}id is duplicated`);
      else seen.add(d.id);
      nonEmptyStr(errors, d, 'name', 0, p);
      if (!isObj(d.criteria)) errors.push(`${p}criteria must be an object`);
      else {
        for (const [li, [lvl, text]] of Object.entries(d.criteria).entries()) {
          if (levelsOk && !r.levels.includes(lvl)) errors.push(`${p}criteria has a level at position ${li} that is not in levels`);
          if (!isStr(text)) errors.push(`${p}criteria[${li}] must be a string`);
        }
      }
      if ('rule' in d) {
        const rule = d.rule;
        if (!isObj(rule)) return errors.push(`${p}rule must be an object`);
        Object.keys(rule).forEach((k, i) => { if (!['kinds', 'roles', 'keywords'].includes(k)) errors.push(`${p}rule has an unknown key at position ${i}`); });
        if ('kinds' in rule && !(isStrArr(rule.kinds) && rule.kinds.every((k) => KINDS.includes(k)))) errors.push(`${p}rule.kinds must be an array of valid kinds`);
        if ('roles' in rule && !(isStrArr(rule.roles) && rule.roles.every((k) => ROLES.includes(k)))) errors.push(`${p}rule.roles must be an array of valid roles`);
        if ('keywords' in rule && !isStrArr(rule.keywords)) errors.push(`${p}rule.keywords must be an array of strings`);
      }
    });
  }
  return result(errors);
}

export function validateProfile(p) {
  if (!isObj(p)) return result(['profile must be an object']);
  const errors = [];
  for (const k of ['name', 'role', 'level', 'employer']) nonEmptyStr(errors, p, k);
  if (!isDate(p.collect_from)) errors.push('collect_from must be a valid YYYY-MM-DD');
  if (!Array.isArray(p.sources)) errors.push('sources must be an array');
  else {
    p.sources.forEach((s, i) => {
      if (!isObj(s)) return errors.push(`sources[${i}] must be an object`);
      nonEmptyStr(errors, s, 'source', 0, `sources[${i}].`);
      nonEmptyStr(errors, s, 'connector', 0, `sources[${i}].`);
      if (!isStrArr(s.scopes)) errors.push(`sources[${i}].scopes must be an array of strings`);
    });
  }
  if ('target_level' in p && !isStr(p.target_level)) errors.push('target_level must be a string');
  for (const k of ['confidential_terms', 'confidential_domains']) {
    if (k in p && !isStrArr(p[k])) errors.push(`${k} must be an array of strings`);
  }
  return result(errors);
}

export function validateTemplateMeta(m) {
  if (!isObj(m)) return result(['template meta must be an object']);
  const errors = [];
  for (const k of ['name', 'description', 'purpose', 'audience', 'window', 'length']) nonEmptyStr(errors, m, k);
  if (!['internal', 'external'].includes(m.audience_scope)) errors.push('audience_scope must be "internal" or "external"');
  if (!['time', 'dimension', 'concern', 'story', 'project'].includes(m.group_by)) errors.push('group_by must be time, dimension, concern, story or project');
  if (!['current', 'target', 'none'].includes(m.level)) errors.push('level must be current, target or none');
  for (const k of ['required_inputs', 'sections', 'framing', 'uses_fields']) {
    if (!isStrArr(m[k])) errors.push(`${k} must be an array of strings`);
  }
  if ('variants' in m && !isStrArr(m.variants)) errors.push('variants must be an array of strings');
  return result(errors);
}
