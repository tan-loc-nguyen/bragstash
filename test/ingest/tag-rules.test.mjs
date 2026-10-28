import { describe, it, expect } from 'vitest';
import { applyRules } from '../../scripts/lib/tag-rules.mjs';
import { record } from './helpers.mjs';

const rubric = {
  dimensions: [
    { id: 'review', rule: { kinds: ['pr-reviewed'], roles: [] } },
    { id: 'ops', rule: { keywords: ['incident'] } },
    { id: 'reviewer-only', rule: { roles: ['reviewer'] } },
    { id: 'manual-only' },
  ],
};

describe('applyRules', () => {
  it('kinds match, empty roles match any role', () => {
    expect(applyRules(record({ kind: 'pr-reviewed', role: 'author' }), rubric)).toContain('review');
    expect(applyRules(record({ kind: 'pr-authored' }), rubric)).not.toContain('review');
  });
  it('keywords match title case-insensitively', () => {
    expect(applyRules(record({ title: 'Incident review for checkout' }), rubric)).toContain('ops');
  });
  it('keywords match summary', () => {
    expect(applyRules(record({ summary: 'Led the INCIDENT response' }), rubric)).toContain('ops');
  });
  it('roles are enforced', () => {
    expect(applyRules(record({ role: 'reviewer' }), rubric)).toContain('reviewer-only');
    expect(applyRules(record({ role: 'author' }), rubric)).not.toContain('reviewer-only');
  });
  it('a dimension without rule never tags', () => {
    expect(applyRules(record({ kind: 'pr-reviewed', role: 'reviewer', title: 'incident' }), rubric)).not.toContain('manual-only');
  });
  it('an empty rule tags nothing, because tags are add-only', () => {
    const r = { dimensions: [{ id: 'a', rule: {} }, { id: 'b', rule: { kinds: [], roles: [], keywords: [] } }, { id: 'c', rule: { keywords: [] } }] };
    expect(applyRules(record({ kind: 'pr-authored', title: 'anything' }), r)).toEqual([]);
  });
  it('a rule with only kinds still works', () => {
    const r = { dimensions: [{ id: 'a', rule: { kinds: ['pr-authored'] } }] };
    expect(applyRules(record({ kind: 'pr-authored' }), r)).toEqual(['a']);
    expect(applyRules(record({ kind: 'issue' }), r)).toEqual([]);
  });
});

describe('applyRules with null lists (F14)', () => {
  it('a null kinds, roles or keywords is treated as empty and does not throw', () => {
    const r = { dimensions: [
      { id: 'a', rule: { kinds: null, roles: null, keywords: ['incident'] } },
      { id: 'b', rule: { kinds: ['pr-reviewed'], roles: null, keywords: null } },
      { id: 'c', rule: { kinds: null, roles: null, keywords: null } },
    ] };
    expect(applyRules(record({ kind: 'pr-reviewed', title: 'incident' }), r)).toEqual(['a', 'b']);
  });
});
