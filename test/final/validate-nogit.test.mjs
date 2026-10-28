import { describe, it, expect } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { validateStash } from '../../scripts/validate.mjs';
import { makeHome } from '../ingest/helpers.mjs';

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..', '..');
const WARNING = 'not a git checkout: git safety not checked';

describe('F5 validate outside a git checkout', () => {
  it('a failing tracked() check gives a warning, not a crash', async () => {
    process.env.BRAGSTASH_HOME = await makeHome();
    const r = await validateStash({ tracked: async () => { throw new Error('fatal: not a git repository'); } });
    expect(r).toMatchObject({ ok: true, tracked_data_files: [], warnings: [WARNING] });
  });
  it('the CLI in a copy without .git prints the warning and exits 0', async () => {
    const copy = await fs.realpath(await fs.mkdtemp(join(os.tmpdir(), 'bragstash-nogit-')));
    await fs.cp(join(root, 'scripts'), join(copy, 'scripts'), { recursive: true });
    await fs.copyFile(join(root, 'package.json'), join(copy, 'package.json'));
    await fs.symlink(join(root, 'node_modules'), join(copy, 'node_modules'));
    const home = await makeHome();
    const r = spawnSync(process.execPath, [join(copy, 'scripts', 'validate.mjs')], { encoding: 'utf8', env: { ...process.env, BRAGSTASH_HOME: home } });
    expect(r.status).toBe(0);
    expect(JSON.parse(r.stdout)).toMatchObject({ ok: true, tracked_data_files: [], warnings: [WARNING] });
  });
  it('a clean git checkout has no warnings key', async () => {
    process.env.BRAGSTASH_HOME = await makeHome();
    expect(await validateStash({ tracked: async () => [] })).not.toHaveProperty('warnings');
  });
});
