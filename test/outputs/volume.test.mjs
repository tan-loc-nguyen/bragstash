import { describe, it, expect } from 'vitest';
import { findVolumeMetrics } from '../../scripts/lib/output-checks.mjs';

const MUST_FLAG = [
  'a single 4,210-line PR',
  '+12,904 / −877',
  '137 files',
  'Authored 212 PRs',
  '409 reviewed',
  '91 unit tests',
  '7 design docs',
  '18 Confluence pages',
  '#2204 (4210+)',
  'averaged 4 PRs per week',
  '1.2k lines',
  '28k lines',
  '4K LOC',
  '1.5K commits',
  '155 new unit tests',
  '35 unit and integration tests',
  '300 code reviews',
  '11 written design docs',
  '12 pull-requests',
  '300 Jira tickets',
];
const MUST_PASS = [
  '$90/day → $0',
  '~80K users migrated',
  'checkout timeouts 600/day → 40/day',
  '~90 log statements/request → ~10',
  '~11 pricing paths across ~5 surfaces → one contract',
  '~22% faster search responses',
  'cut checkout from 4 pages to 1',
  'abandonment fell from 41% to 33%',
];

describe('volume-metric patterns', () => {
  for (const s of MUST_FLAG) it(`flags: ${s}`, () => expect(findVolumeMetrics(s).length).toBeGreaterThan(0));
  for (const s of MUST_PASS) it(`passes: ${s}`, () => expect(findVolumeMetrics(s)).toEqual([]));

  it('flags a metric embedded in a longer sentence', () => {
    expect(findVolumeMetrics('Shipped it in one 3,118 lines change.').length).toBeGreaterThan(0);
  });
});
