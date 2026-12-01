import { describe, it, expect } from 'vitest';
import { sinceFor, advance, sixMonthsBefore } from '../../scripts/lib/cursors.mjs';

const cur = (hw) => ({ 'github|acme/api': { high_watermark: hw, backfill: { next_window_to: null } } });

describe('cursors', () => {
  it('no cursor gives collectFrom as a full ISO timestamp', () => {
    expect(sinceFor({}, 'github', 'acme/api', '2025-01-01')).toBe('2025-01-01T00:00:00Z');
  });
  it('a cursor gives high watermark minus 3 days', () => {
    expect(sinceFor(cur('2025-11-20T00:00:00Z'), 'github', 'acme/api', '2025-01-01')).toBe('2025-11-17T00:00:00.000Z');
  });
  it('advance sets a new cursor and keeps the rest', () => {
    const next = advance({}, 'github', 'acme/api', '2025-11-20T00:00:00Z');
    expect(next['github|acme/api'].high_watermark).toBe('2025-11-20T00:00:00.000Z');
  });
  it('compares instants across offsets', () => {
    const before = cur('2025-11-20T00:00:00Z');
    const after = advance(before, 'github', 'acme/api', '2025-11-20T05:00:00+07:00');
    expect(after['github|acme/api'].high_watermark).toBe('2025-11-20T00:00:00Z');
    const later = advance(before, 'github', 'acme/api', '2025-11-20T09:00:00+07:00');
    expect(later['github|acme/api'].high_watermark).toBe('2025-11-20T02:00:00.000Z');
  });
  it('does not mutate its input and preserves backfill', () => {
    const before = cur('2025-11-01T00:00:00Z');
    before['github|acme/api'].backfill.next_window_to = '2025-06-01T00:00:00Z';
    const after = advance(before, 'github', 'acme/api', '2025-11-05T00:00:00Z');
    expect(before['github|acme/api'].high_watermark).toBe('2025-11-01T00:00:00Z');
    expect(after['github|acme/api'].backfill.next_window_to).toBe('2025-06-01T00:00:00Z');
  });
});

describe('sixMonthsBefore', () => {
  it.each([
    ['2026-12-02', '2026-06-02'],
    ['2026-08-31', '2026-02-28'],
    ['2028-08-31', '2028-02-29'],
    ['2026-03-15', '2025-09-15'],
  ])('%s -> %s, clamped to the end of a shorter month', (today, expected) => {
    expect(sixMonthsBefore(today)).toBe(expected);
  });
});
