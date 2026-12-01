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

describe('F13 praise ids come from native ids', () => {
  const dir = join(root, 'skills', 'collect', 'sources');
  for (const f of fs.readdirSync(dir)) {
    it(`${f} has no ordinal praise id and says to use the native id`, () => {
      const text = fs.readFileSync(join(dir, f), 'utf8');
      expect(text).not.toMatch(/praise-<n>/);
      expect(text).toMatch(/native id/);
    });
  }
});

describe('F15 setup mentions the PDF browser step', () => {
  it("setup says PDF export needs the plugin's own playwright install chromium once, as an optional step", () => {
    const text = read('skills', 'setup', 'SKILL.md');
    expect(text).toContain('node "${CLAUDE_PLUGIN_ROOT}/node_modules/playwright/cli.js" install chromium');
    expect(text).toMatch(/PDF export \(optional\)/);
  });
});
