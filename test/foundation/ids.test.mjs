import { describe, it, expect } from 'vitest';
import { makeId, manualId, fileNameForId, evidenceFile } from '../../scripts/lib/ids.mjs';

describe('ids', () => {
  it('makeId', () => {
    expect(makeId('github', 'acme/api#123')).toBe('github:acme/api#123');
  });

  it('manualId slugs the title', () => {
    expect(manualId('2025-11-30', 'Led incident review')).toBe('manual:2025-11-30-led-incident-review');
  });

  it('manualId rejects a bad date', () => {
    expect(() => manualId('30/11/2025', 'x')).toThrow();
  });

  it('fileNameForId is 24 hex chars + .json and stable', () => {
    const a = fileNameForId('github:acme/api#123');
    expect(a).toMatch(/^[0-9a-f]{24}\.json$/);
    expect(fileNameForId('github:acme/api#123')).toBe(a);
    expect(fileNameForId('github:acme/api#124')).not.toBe(a);
  });

  it('evidenceFile is evidence/<source>/<file>', () => {
    const id = 'github:acme/api#123';
    expect(evidenceFile({ id, source: 'github' })).toBe(`evidence/github/${fileNameForId(id)}`);
  });
});
