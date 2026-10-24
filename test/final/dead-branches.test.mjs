import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..', '..');
const read = (...p) => fs.readFileSync(join(root, ...p), 'utf8');

describe('F11 dead branches are gone', () => {
  it('help does not handle an exit 3 from runs.mjs unacked (it never exits 3)', () => {
    expect(read('skills', 'help', 'SKILL.md')).not.toMatch(/exits 3/);
  });
  it('doctor has no code === 3 branch for the schedule check', () => {
    const src = read('scripts', 'doctor.mjs');
    expect(src).not.toMatch(/s\.code === 3/);
    expect(src).toMatch(/v\.code === 3/); // validate really can exit 3: that one stays
  });
});
