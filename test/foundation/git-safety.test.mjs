import { describe, it, expect } from 'vitest';
import { trackedDataFiles } from '../../scripts/lib/git-safety.mjs';
import { scanText } from '../../scripts/lib/secrets.mjs';

describe('git-safety', () => {
  it('trackedDataFiles excludes data/.gitkeep (nothing else is tracked here)', async () => {
    expect(await trackedDataFiles()).toEqual([]);
  });
});

describe('secrets stub', () => {
  it('returns text unchanged with no findings', async () => {
    expect(await scanText('hello')).toEqual({ redacted: 'hello', findings: [], unredactable: false });
  });
});
