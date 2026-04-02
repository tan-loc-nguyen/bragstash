import { describe, it, expect } from 'vitest';
import { mergeRecord, applyUpdate } from '../../scripts/lib/merge.mjs';
import { withDefaults } from '../../scripts/lib/schema.mjs';
import { record } from './helpers.mjs';

const rec = (o) => withDefaults(record(o));

describe('mergeRecord', () => {
  it('a missing existing record is new', () => {
    const { record: r, change } = mergeRecord(null, rec());
    expect(change).toBe('new');
    expect(r.id).toBe('github:northwind/api#1');
  });

  it('unions dimensions and their origins', () => {
    const a = rec({ dimensions: ['collaboration'], dimension_origin: { rule: [], ai: ['collaboration'], manual: [] } });
    const b = rec({ dimensions: ['operational-excellence'], dimension_origin: { rule: ['operational-excellence'], ai: [], manual: [] } });
    const { record: r, change } = mergeRecord(a, b);
    expect(r.dimensions).toEqual(['collaboration', 'operational-excellence']);
    expect(r.dimension_origin).toEqual({ rule: ['operational-excellence'], ai: ['collaboration'], manual: [] });
    expect(change).toBe('updated');
  });

  it('same id from two scopes stays one record', () => {
    const a = rec({ scope: 'northwind/api', dimensions: ['collaboration'] });
    const same = mergeRecord(a, rec({ scope: 'mentions', dimensions: ['collaboration'] }));
    expect(same.record.scope).toBe('northwind/api');
    expect(same.change).toBe('unchanged');
    const more = mergeRecord(a, rec({ scope: 'mentions', dimensions: ['operational-excellence'] }));
    expect(more.record.scope).toBe('northwind/api');
    expect(more.record.dimensions).toEqual(['collaboration', 'operational-excellence']);
    expect(more.change).toBe('updated');
  });

  it('a locked impact survives an incoming new impact', () => {
    const a = rec({ impact: 'Mine', locked: ['impact'], content_hash: 'h1' });
    const { record: r } = mergeRecord(a, rec({ impact: 'Theirs', content_hash: 'h2' }));
    expect(r.impact).toBe('Mine');
  });

  it('an equal content_hash keeps the old summary', () => {
    const a = rec({ summary: 'old', content_hash: 'h1' });
    const { record: r, change } = mergeRecord(a, rec({ summary: 'new', content_hash: 'h1' }));
    expect(r.summary).toBe('old');
    expect(change).toBe('unchanged');
  });

  it('a different content_hash replaces summary and impact', () => {
    const a = rec({ summary: 'old', impact: 'oi', content_hash: 'h1' });
    const { record: r, change } = mergeRecord(a, rec({ summary: 'new', impact: 'ni', content_hash: 'h2' }));
    expect(r.summary).toBe('new');
    expect(r.impact).toBe('ni');
    expect(change).toBe('updated');
  });

  it('an older incoming updated_at does not replace content even when the hash differs', () => {
    const a = rec({ summary: 'newer', content_hash: 'h2', updated_at: '2025-11-20T00:00:00Z' });
    const { record: r, change } = mergeRecord(a, rec({ summary: 'stale', content_hash: 'h1', updated_at: '2025-11-19T00:00:00Z' }));
    expect(r.summary).toBe('newer');
    expect(r.content_hash).toBe('h2');
    expect(change).toBe('unchanged');
  });

  it('updated_at takes the later instant, not the later string', () => {
    const a = rec({ updated_at: '2025-11-20T00:00:00Z' });
    const earlier = mergeRecord(a, rec({ updated_at: '2025-11-20T05:00:00+07:00' }));
    expect(earlier.record.updated_at).toBe('2025-11-20T00:00:00Z');
    const later = mergeRecord(a, rec({ updated_at: '2025-11-20T09:00:00+07:00' }));
    expect(later.record.updated_at).toBe('2025-11-20T09:00:00+07:00');
  });
});

describe('applyUpdate', () => {
  it('a manual update adds to locked and sets origin', () => {
    const r = applyUpdate(rec(), { id: 'x', origin: 'manual', dimensions_add: ['collaboration'], impact: 'Cut p95 by half' });
    expect(r.dimensions).toEqual(['collaboration']);
    expect(r.dimension_origin.manual).toEqual(['collaboration']);
    expect(r.impact).toBe('Cut p95 by half');
    expect(r.locked).toEqual(expect.arrayContaining(['dimensions', 'impact']));
  });

  it('a manual update without impact locks only dimensions', () => {
    const r = applyUpdate(rec(), { id: 'x', origin: 'manual', dimensions_add: ['collaboration'] });
    expect(r.locked).toEqual(['dimensions']);
  });

  it('an ai update never touches locked fields', () => {
    const base = rec({ impact: 'Mine', locked: ['impact'] });
    const r = applyUpdate(base, { id: 'x', origin: 'ai', dimensions_add: ['collaboration'], impact: 'AI guess' });
    expect(r.impact).toBe('Mine');
    expect(r.dimensions).toEqual(['collaboration']);
    expect(r.dimension_origin.ai).toEqual(['collaboration']);
  });

  it('an ai update does not add dimensions once dimensions is locked', () => {
    const base = rec({ locked: ['dimensions'], dimensions: ['collaboration'] });
    const r = applyUpdate(base, { id: 'x', origin: 'ai', dimensions_add: ['operational-excellence'] });
    expect(r.dimensions).toEqual(['collaboration']);
  });
});
