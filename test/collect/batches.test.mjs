import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateBatch } from '../../scripts/lib/schema.mjs';
import { ingestBatch } from '../../scripts/lib/ingest-core.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const sourcesDir = join(root, 'skills', 'collect', 'sources');
const families = fs.existsSync(sourcesDir)
  ? fs.readdirSync(sourcesDir).filter((f) => f.endsWith('.md')).map((f) => f.slice(0, -3)).filter((f) => f !== 'generic')
  : [];
const EXPECTED = ['atlassian', 'figma', 'github', 'google-drive', 'linear', 'notion', 'slack'];

describe('source guides and example batches', () => {
  it('ships a guide for every v1 family plus generic', () => {
    expect(families.sort()).toEqual(EXPECTED);
    expect(fs.existsSync(join(sourcesDir, 'generic.md'))).toBe(true);
  });

  for (const family of EXPECTED) {
    describe(family, () => {
      const file = join(root, 'examples', 'batches', `${family}.json`);
      it('has an example batch', () => {
        expect(fs.existsSync(file)).toBe(true);
      });
      it('passes validateBatch', () => {
        const b = JSON.parse(fs.readFileSync(file, 'utf8'));
        const r = validateBatch(b);
        expect(r.errors).toEqual([]);
        expect(r.ok).toBe(true);
      });
      it('ingests with no rejected or quarantined records', async () => {
        const home = fs.mkdtempSync(join(os.tmpdir(), 'bragstash-p5-'));
        fs.copyFileSync(join(root, 'examples', 'rubric.yml'), join(home, 'rubric.yml'));
        fs.copyFileSync(join(root, 'examples', 'profile.yml'), join(home, 'profile.yml'));
        fs.mkdirSync(join(home, 'inbox'), { recursive: true });
        const dest = join(home, 'inbox', `${family}.json`);
        fs.copyFileSync(file, dest);
        process.env.BRAGSTASH_HOME = home;
        const out = await ingestBatch(dest);
        expect(out.rejected).toEqual([]);
        expect(out.quarantined).toEqual([]);
        expect(out.new).toBeGreaterThan(0);
      });
      it('starts at collect_from, so the cursor advances with no gap', async () => {
        const b = JSON.parse(fs.readFileSync(file, 'utf8'));
        expect(b.window.from).toBe('2025-10-01T00:00:00Z');
        const home = fs.mkdtempSync(join(os.tmpdir(), 'bragstash-p5-'));
        fs.copyFileSync(join(root, 'examples', 'rubric.yml'), join(home, 'rubric.yml'));
        fs.copyFileSync(join(root, 'examples', 'profile.yml'), join(home, 'profile.yml'));
        fs.mkdirSync(join(home, 'inbox'), { recursive: true });
        const dest = join(home, 'inbox', `${family}.json`);
        fs.copyFileSync(file, dest);
        process.env.BRAGSTASH_HOME = home;
        const out = await ingestBatch(dest);
        expect(out.cursor.advanced).toBe(true);
        expect(out.cursor.gap).toBeFalsy();
      });
    });
  }
});
