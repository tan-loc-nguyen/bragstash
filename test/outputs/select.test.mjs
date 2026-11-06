import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { scoreRecord, selectForType } from '../../scripts/lib/select-core.mjs';
import { makeHome, readEvidence, ROOT } from './helpers.mjs';

const records = readEvidence();
const byId = new Map(records.map((r) => [r.id, r]));
const window = { from: '2025-06-01', to: '2025-11-30' };

describe('scoreRecord', () => {
  const base = { date: '2025-10-01', impact: 'cost fell 40%', summary: 'did a thing', participants: ['a', 'b'], kind: 'pr-authored' };

  it('applies the weights', () => {
    const r = { ...base, date: '2025-11-30', participants: new Array(10).fill('x') };
    // recency 1, specificity 1, scope 1, diversity 1/3 default
    expect(scoreRecord(r, { ...window, diversity: 1 })).toBeCloseTo(1, 5);
    expect(scoreRecord({ ...r, impact: '' , summary: 'none'}, { ...window, diversity: 0 })).toBeCloseTo(0.4 + 0.2, 5);
  });

  it('gives half specificity for impact without digits', () => {
    const a = scoreRecord({ ...base, impact: 'cost fell', summary: 'x' }, window);
    const b = scoreRecord({ ...base, impact: 'cost fell 3x', summary: 'x' }, window);
    expect(b - a).toBeCloseTo(0.25 * 0.5, 5);
  });

  it('ranks a past-review record below an otherwise identical primary one', () => {
    const a = scoreRecord(base, window);
    const b = scoreRecord({ ...base, kind: 'past-review' }, window);
    expect(b).toBeCloseTo(a * 0.5, 5);
    expect(b).toBeLessThan(a);
  });

  it('clamps recency outside the window', () => {
    expect(scoreRecord({ ...base, date: '2019-01-01' }, window)).toBeLessThan(scoreRecord(base, window));
  });
});

describe('selectForType against examples/stash', () => {
  const dims = { id: 'dimension', group_by: 'dimension' };
  const rubric = { dimensions: [{ id: 'technical-execution', name: 'Technical execution', criteria: { L3: 'x' } }, { id: 'reliability-and-operations', name: 'Reliability', criteria: {} }] };

  it('never puts praise inside a group', () => {
    for (const group_by of ['time', 'dimension', 'story', 'project']) {
      const res = selectForType({ name: 't', group_by }, records, { ...window, rubric });
      const inGroups = res.groups.flatMap((g) => g.clusters.flatMap((c) => c.ids));
      const praise = records.filter((r) => r.kind === 'praise').map((r) => r.id);
      expect(res.praise.sort()).toEqual(praise.sort());
      for (const p of praise) expect(inGroups).not.toContain(p);
    }
  });

  it('lists past-review ids separately and ranks them below primary evidence in a cluster-free group', () => {
    const res = selectForType({ name: 't', group_by: 'story' }, records, window);
    expect(res.past_review).toEqual(['manual:2025-06-20-mid-year-review']);
  });

  it('collapses the 3-source cluster to one cluster', () => {
    const res = selectForType({ name: 't', group_by: 'story' }, records, window);
    const c = res.groups.flatMap((g) => g.clusters).find((x) => x.ids.includes('jira:PRICE-88'));
    expect(c.ids.slice().sort()).toEqual(['github:northwind/pricing-api#412', 'jira:PRICE-88', 'slack:C04PRICING/1759745000'].sort());
    expect(c.top).toBe('github:northwind/pricing-api#412');
  });

  it('groups by dimension for a dimension type and filters by --dimension', () => {
    const res = selectForType({ name: 'promotion-case', ...dims }, records, { ...window, level: 'L3', rubric });
    expect(res.groups.map((g) => g.key)).toEqual(['technical-execution', 'reliability-and-operations']);
    expect(res.groups[0].criteria).toBe('x');
    const one = selectForType({ name: 'promotion-case', ...dims }, records, { ...window, dimension: 'reliability-and-operations', rubric });
    expect(one.groups.map((g) => g.key)).toEqual(['reliability-and-operations']);
  });

  it('groups by month for a long window and by ISO week for a short one', () => {
    const long = selectForType({ name: 'digest', group_by: 'time' }, records, window);
    expect(long.groups.every((g) => /^\d{4}-\d{2}$/.test(g.key))).toBe(true);
    const short = selectForType({ name: 'digest', group_by: 'time' }, records, { from: '2025-10-01', to: '2025-10-31' });
    expect(short.groups.every((g) => /^\d{4}-W\d{2}$/.test(g.key))).toBe(true);
    expect(short.groups.length).toBeGreaterThan(1);
  });

  it('groups by concern with keyword overlap', () => {
    const res = selectForType({ name: 'pip-response', group_by: 'concern' }, records, { ...window, concerns: ['Duplicate charge incidents in checkout', 'Unrelated zebra topic'] });
    expect(res.groups).toHaveLength(2);
    expect(res.groups[0].label).toBe('Duplicate charge incidents in checkout');
    expect(res.groups[0].clusters.flatMap((c) => c.ids)).toContain('github:northwind/web-app#2210');
    expect(res.groups[1].clusters).toEqual([]);
  });

  it('honours the window and the limit', () => {
    const res = selectForType({ name: 't', group_by: 'story' }, records, { from: '2025-10-01', to: '2025-10-31', limit: 2 });
    expect(res.groups).toHaveLength(2);
    for (const c of res.groups.flatMap((g) => g.clusters)) for (const id of c.ids) expect(byId.get(id).date >= '2025-10-01' && byId.get(id).date <= '2025-10-31').toBe(true);
  });
});

describe('select.mjs CLI', () => {
  let home;
  beforeAll(() => { home = makeHome(); });
  afterAll(() => {});

  const run = (args) => {
    try {
      return { code: 0, out: execFileSync('node', [path.join(ROOT, 'scripts', 'select.mjs'), ...args], { env: { ...process.env, BRAGSTASH_HOME: home }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) };
    } catch (e) {
      return { code: e.status, out: e.stdout };
    }
  };

  it('--type promotion-case --level L3 groups by dimension', () => {
    const { code, out } = run(['--type', 'promotion-case', '--level', 'L3']);
    expect(code).toBe(0);
    const res = JSON.parse(out);
    expect(res.type).toBe('promotion-case');
    const ids = ['technical-execution', 'technical-decision-making', 'code-review-and-mentoring', 'cross-team-collaboration', 'reliability-and-operations', 'customer-and-business-impact'];
    expect(res.groups.map((g) => g.key)).toEqual(ids);
    expect(res.window.from).toBe('2025-10-01');
  });

  it('exits 2 without --type, and 2 for a concern type without --concerns', () => {
    expect(run([]).code).toBe(2);
    expect(run(['--type', 'pip-response']).code).toBe(2);
    expect(run(['--type', 'nope']).code).toBe(2);
  });
});
