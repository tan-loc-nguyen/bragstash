import { describe, it, expect } from 'vitest';
import {
  KINDS, ROLES, RAW_FIELDS, VOLUME_FIELDS, LIMITS, EVIDENCE_FIELDS,
  validateRecord, validateBatch, validateRubric, validateProfile, validateTemplateMeta, validateUpdate, withDefaults,
} from '../../scripts/lib/schema.mjs';

const record = () => ({
  id: 'github:northwind/api#123',
  source: 'github',
  scope: 'northwind/api',
  kind: 'pr-authored',
  role: 'author',
  title: 'Cache checkout lookups',
  url: 'https://github.com/northwind/api/pull/123',
  date: '2025-10-02',
  updated_at: '2025-10-04T16:12:00+07:00',
  employer: 'northwind',
  summary: 'Added a read-through cache for checkout lookups.',
  impact: 'Checkout timeouts dropped from 600/day to 40/day.',
  related_keys: ['PROJ-42'],
  participants: ['Sam Okafor'],
  dimensions: ['technical-decision-making'],
  dimension_origin: { rule: ['technical-decision-making'], ai: [], manual: [] },
  content_hash: 'abc123',
  locked: [],
  redactions: 0,
  collected_at: '2025-11-30T08:00:00Z',
  agent: 'claude-code',
  connector: 'mcp__github',
});

const errs = (r) => validateRecord(r).errors.join('\n');

describe('schema constants', () => {
  it('match the spec', () => {
    expect(KINDS).toEqual(['pr-authored', 'pr-reviewed', 'issue', 'doc', 'doc-comment', 'thread', 'praise', 'design', 'meeting', 'manual', 'past-review']);
    expect(ROLES).toEqual(['author', 'reviewer', 'contributor', 'mentioned', 'recipient']);
    expect(RAW_FIELDS).toEqual(['body', 'content', 'text', 'diff', 'patch', 'transcript', 'html', 'markdown']);
    expect(VOLUME_FIELDS).toEqual(['additions', 'deletions', 'files_changed', 'changed_files', 'lines', 'loc', 'comments_count', 'comment_count', 'commits_count', 'review_count']);
    expect(LIMITS).toMatchObject({ summary: 400, impact: 400, praise_quote: 300, title: 300 });
  });
  it('EVIDENCE_FIELDS is exactly the 7.1 record fields', () => {
    expect([...EVIDENCE_FIELDS].sort()).toEqual([
      'agent', 'collected_at', 'connector', 'content_hash', 'date', 'dimension_origin', 'dimensions', 'employer', 'id', 'impact',
      'kind', 'locked', 'participants', 'praise', 'redactions', 'related_keys', 'role', 'scope', 'source', 'summary', 'title',
      'updated_at', 'url',
    ]);
  });
});

describe('validateRecord', () => {
  it('passes a full valid record', () => {
    expect(validateRecord(record())).toEqual({ ok: true, errors: [] });
  });

  it('passes a minimal record (optionals omitted)', () => {
    const r = record();
    for (const k of ['impact', 'related_keys', 'participants', 'dimension_origin', 'content_hash', 'locked', 'redactions']) delete r[k];
    expect(validateRecord(r).ok).toBe(true);
  });

  it.each(['body', 'diff', 'additions'])('rejects %s and names the field', (f) => {
    const r = { ...record(), [f]: 'x' };
    const res = validateRecord(r);
    expect(res.ok).toBe(false);
    expect(res.errors.join('\n')).toContain(f);
  });

  it.each(['content', 'text', 'patch', 'transcript', 'html', 'markdown'])('rejects raw field %s', (f) => {
    expect(errs({ ...record(), [f]: 'x' })).toMatch(new RegExp(`raw.*${f}`));
  });

  it.each(['deletions', 'files_changed', 'changed_files', 'lines', 'loc', 'comments_count', 'comment_count', 'commits_count', 'review_count'])('rejects volume field %s', (f) => {
    expect(errs({ ...record(), [f]: 3 })).toMatch(new RegExp(`volume.*${f}`));
  });

  it('rejects an unknown field foo', () => {
    const res = validateRecord({ ...record(), foo: 1 });
    expect(res.ok).toBe(false);
    expect(res.errors.join('\n')).toContain('unknown field at position');
    expect(res.errors.join('\n')).not.toContain('foo');
  });

  it('enforces the summary limit at 400', () => {
    expect(validateRecord({ ...record(), summary: 'a'.repeat(401) }).ok).toBe(false);
    expect(validateRecord({ ...record(), summary: 'a'.repeat(400) }).ok).toBe(true);
  });

  it('enforces impact, title and praise.quote limits', () => {
    expect(validateRecord({ ...record(), impact: 'a'.repeat(401) }).ok).toBe(false);
    expect(validateRecord({ ...record(), title: 'a'.repeat(301) }).ok).toBe(false);
    const p = { ...record(), kind: 'praise', role: 'recipient', praise: { from: 'Sam', from_role: 'manager', quote: 'a'.repeat(301) } };
    expect(validateRecord(p).ok).toBe(false);
    p.praise.quote = 'a'.repeat(300);
    expect(validateRecord(p).ok).toBe(true);
  });

  it('rejects kind "pr"', () => {
    expect(validateRecord({ ...record(), kind: 'pr' }).ok).toBe(false);
  });

  it('requires praise.quote when kind is praise', () => {
    const base = { ...record(), kind: 'praise', role: 'recipient' };
    expect(errs(base)).toContain('praise');
    expect(errs({ ...base, praise: { from: 'Sam', from_role: 'manager', quote: '' } })).toContain('quote');
    expect(validateRecord({ ...base, praise: { from: 'Sam', from_role: 'manager', quote: 'Great work' } }).ok).toBe(true);
  });

  it('rejects praise on a non-praise record', () => {
    expect(validateRecord({ ...record(), praise: { from: 'a', from_role: 'b', quote: 'c' } }).ok).toBe(false);
  });

  it('allows an empty url only for manual and past-review', () => {
    expect(validateRecord({ ...record(), url: '' }).ok).toBe(false);
    expect(validateRecord({ ...record(), url: '', kind: 'manual', role: 'contributor', id: 'github:x' }).ok).toBe(true);
    expect(validateRecord({ ...record(), url: '', kind: 'past-review' }).ok).toBe(true);
  });

  it('checks date and timestamp formats', () => {
    expect(validateRecord({ ...record(), date: '2025-13-01' }).ok).toBe(false);
    expect(validateRecord({ ...record(), date: '10/02/2025' }).ok).toBe(false);
    expect(validateRecord({ ...record(), updated_at: '2025-10-04T09:12:00' }).ok).toBe(false);
    expect(validateRecord({ ...record(), updated_at: '2025-10-04T09:12:00Z' }).ok).toBe(true);
    expect(validateRecord({ ...record(), collected_at: 'yesterday' }).ok).toBe(false);
  });

  it('requires agent claude-code and every required field', () => {
    expect(validateRecord({ ...record(), agent: 'codex' }).ok).toBe(false);
    for (const k of ['id', 'source', 'scope', 'kind', 'role', 'title', 'url', 'date', 'updated_at', 'employer', 'summary', 'dimensions', 'collected_at', 'agent', 'connector']) {
      const r = record();
      delete r[k];
      const res = validateRecord(r);
      expect(res.ok, k).toBe(false);
      expect(res.errors.join('\n'), k).toContain(k);
    }
  });

  it('requires the id to start with <source>:', () => {
    expect(validateRecord({ ...record(), id: 'jira:PROJ-1' }).ok).toBe(false);
  });

  it('rejects non-objects', () => {
    expect(validateRecord(null).ok).toBe(false);
    expect(validateRecord([]).ok).toBe(false);
  });
});

describe('withDefaults', () => {
  it('fills arrays, redactions and impact', () => {
    const r = withDefaults({ id: 'x' });
    expect(r).toMatchObject({ impact: '', related_keys: [], participants: [], locked: [], redactions: 0, dimension_origin: { rule: [], ai: [], manual: [] } });
  });
});

describe('validateBatch', () => {
  const batch = () => ({
    op: 'records', source: 'github', scope: 'northwind/api', connector: 'mcp__github', agent: 'claude-code',
    complete: true, window: { from: '2025-10-01T00:00:00Z', to: '2025-11-30T00:00:00Z' }, records: [record()],
  });
  it('passes a valid records batch', () => {
    expect(validateBatch(batch())).toEqual({ ok: true, errors: [] });
  });
  it('fails op=records without records', () => {
    const b = batch();
    delete b.records;
    const res = validateBatch(b);
    expect(res.ok).toBe(false);
    expect(res.errors.join('\n')).toContain('records');
  });
  it('fails an unknown op and a non-boolean complete', () => {
    expect(validateBatch({ ...batch(), op: 'delete' }).ok).toBe(false);
    expect(validateBatch({ ...batch(), complete: 'yes' }).ok).toBe(false);
  });
  it('validates updates', () => {
    const b = { ...batch(), op: 'updates', updates: [{ id: 'github:x#1', origin: 'ai', dimensions_add: ['a'] }] };
    delete b.records;
    expect(validateBatch(b).ok).toBe(true);
    expect(validateBatch({ ...b, updates: [{ id: 'github:x#1', origin: 'bot', dimensions_add: [] }] }).ok).toBe(false);
    expect(validateUpdate({ id: 'a:b', origin: 'manual', dimensions_add: [], impact: 'a'.repeat(401) }).ok).toBe(false);
  });
});

describe('validateRubric', () => {
  const rubric = () => ({
    company: 'northwind', levels: ['L3', 'L4'],
    dimensions: [{ id: 'technical-decision-making', name: 'TDM', criteria: { L3: 'a', L4: 'b' }, rule: { kinds: ['pr-reviewed'], roles: ['reviewer'], keywords: ['design'] } }],
  });
  it('passes a valid rubric', () => expect(validateRubric(rubric()).ok).toBe(true));
  it('rejects empty levels, duplicate or non-kebab ids, bad rule values', () => {
    expect(validateRubric({ ...rubric(), levels: [] }).ok).toBe(false);
    const d = rubric();
    d.dimensions.push({ ...d.dimensions[0] });
    expect(validateRubric(d).ok).toBe(false);
    const k = rubric();
    k.dimensions[0].id = 'Not Kebab';
    expect(validateRubric(k).ok).toBe(false);
    const r = rubric();
    r.dimensions[0].rule.kinds = ['pr'];
    expect(validateRubric(r).ok).toBe(false);
    const c = rubric();
    c.dimensions[0].criteria = { L9: 'x' };
    expect(validateRubric(c).ok).toBe(false);
  });
});

describe('validateProfile', () => {
  const profile = () => ({
    name: 'Alex Rivera', role: 'Engineer', level: 'L3', employer: 'northwind', collect_from: '2025-01-01',
    sources: [{ source: 'github', scopes: ['northwind/api'], connector: 'mcp__github' }],
  });
  it('passes a valid profile', () => expect(validateProfile(profile()).ok).toBe(true));
  it('accepts the optional fields', () => {
    expect(validateProfile({ ...profile(), target_level: 'L4', confidential_terms: ['Atlas'], confidential_domains: ['corp.northwind.example'] }).ok).toBe(true);
  });
  it('rejects missing and malformed fields', () => {
    const p = profile();
    delete p.name;
    expect(validateProfile(p).ok).toBe(false);
    expect(validateProfile({ ...profile(), collect_from: 'last year' }).ok).toBe(false);
    expect(validateProfile({ ...profile(), sources: [{ source: 'github', scopes: 'x', connector: 'c' }] }).ok).toBe(false);
  });
});

describe('validateTemplateMeta', () => {
  const meta = () => ({
    name: 'digest', description: 'd', purpose: 'p', audience: 'a', audience_scope: 'internal', group_by: 'time', level: 'none',
    window: 'w', length: 'l', required_inputs: [], sections: ['s'], framing: ['f'], uses_fields: ['summary'],
  });
  it('passes valid meta, with optional variants', () => {
    expect(validateTemplateMeta(meta()).ok).toBe(true);
    expect(validateTemplateMeta({ ...meta(), variants: ['one-page'] }).ok).toBe(true);
  });
  it('rejects bad enums and missing fields', () => {
    expect(validateTemplateMeta({ ...meta(), audience_scope: 'public' }).ok).toBe(false);
    expect(validateTemplateMeta({ ...meta(), group_by: 'week' }).ok).toBe(false);
    expect(validateTemplateMeta({ ...meta(), level: 'senior' }).ok).toBe(false);
    const m = meta();
    delete m.uses_fields;
    expect(validateTemplateMeta(m).ok).toBe(false);
  });
});

describe('validator errors never echo values', () => {
  const S = ['ghp_', 'SECRETSHAPED0123456789abcdef'].join('');
  const bad = {
    id: `${S}:1`, source: 'github', scope: S, kind: S, role: S, title: 1, url: 1, date: S, updated_at: S, employer: 1,
    summary: S.repeat(20), dimensions: [S, 1], collected_at: S, agent: S, connector: 1,
    impact: S.repeat(20), related_keys: [S, 1], participants: [S, 1],
    dimension_origin: { [S]: [S], rule: [1], ai: S }, content_hash: 1, redactions: S, locked: [S],
    praise: { [S]: S, from: 1, quote: S.repeat(20) }, [S]: S,
  };
  const all = (res) => res.errors.join('\n');

  it('validateRecord', () => {
    const res = validateRecord(bad);
    expect(res.ok).toBe(false);
    expect(all(res)).not.toContain('SECRETSHAPED');
    expect(all(validateRecord({ ...bad, source: S }))).not.toContain('SECRETSHAPED');
  });
  it('validateUpdate and validateBatch', () => {
    const upd = { id: 1, origin: S, dimensions_add: [S, 1], impact: S.repeat(20), [S]: 1 };
    expect(all(validateUpdate(upd))).not.toContain('SECRETSHAPED');
    const b = { op: S, source: 1, scope: 1, connector: 1, agent: S, complete: S, window: S, updates: [upd] };
    expect(all(validateBatch(b))).not.toContain('SECRETSHAPED');
  });
  it('validateRubric', () => {
    const r = { company: 1, levels: [S], dimensions: [{ id: S, name: 1, criteria: { [S]: 1 }, rule: { [S]: 1, kinds: [S], roles: [S], keywords: S } }, { id: S, name: 1, criteria: 1 }] };
    expect(all(validateRubric(r))).not.toContain('SECRETSHAPED');
    const dup = { company: 'a', levels: ['L1'], dimensions: [{ id: 'a-b', name: 'x', criteria: {} }, { id: 'a-b', name: 'x', criteria: {} }] };
    expect(all(validateRubric(dup))).toContain('duplicated');
  });
});
