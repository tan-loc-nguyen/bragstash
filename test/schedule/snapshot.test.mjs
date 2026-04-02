import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import { snapshot, changedOutside } from '../../scripts/lib/snapshot.mjs';
import { tmpHome, cleanup } from './helpers.mjs';

const ALLOWED = ['inbox/', 'state/', 'evidence/'];
let root;
beforeEach(async () => {
  root = await tmpHome();
  await fs.mkdir(path.join(root, 'evidence', 'github'), { recursive: true });
  await fs.writeFile(path.join(root, 'evidence', 'github', 'a.json'), '{}');
});
afterEach(() => cleanup(root));

describe('snapshot', () => {
  it('maps relative posix paths to size and mtime', async () => {
    const snap = await snapshot(root);
    expect([...snap.keys()]).toEqual(['evidence/github/a.json']);
    expect(snap.get('evidence/github/a.json').size).toBe(2);
  });
  it('is empty for a missing root', async () => {
    expect((await snapshot(path.join(root, 'nope'))).size).toBe(0);
  });
  it('reports a new file in output/', async () => {
    const before = await snapshot(root);
    await fs.mkdir(path.join(root, 'output'));
    await fs.writeFile(path.join(root, 'output', 'brag.md'), 'x');
    expect(changedOutside(before, await snapshot(root), ALLOWED)).toEqual(['output/brag.md']);
  });
  it('does not report a new file in inbox/', async () => {
    const before = await snapshot(root);
    await fs.mkdir(path.join(root, 'inbox'));
    await fs.writeFile(path.join(root, 'inbox', 'b.json'), '{}');
    expect(changedOutside(before, await snapshot(root), ALLOWED)).toEqual([]);
  });
  it('reports a modified and a deleted file outside the allowed prefixes', async () => {
    await fs.mkdir(path.join(root, 'templates'));
    await fs.writeFile(path.join(root, 'templates', 't.md'), 'one');
    await fs.writeFile(path.join(root, 'profile.yml'), 'a');
    const before = await snapshot(root);
    await fs.writeFile(path.join(root, 'templates', 't.md'), 'longer');
    await fs.rm(path.join(root, 'profile.yml'));
    expect(changedOutside(before, await snapshot(root), ALLOWED).sort()).toEqual(['profile.yml', 'templates/t.md']);
  });
});
