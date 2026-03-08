import { describe, it, expect, vi, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import { join } from 'node:path';
import { writeJsonAtomic, readJson, listJson, appendJsonl, moveFile } from '../../scripts/lib/fsx.mjs';

afterEach(() => vi.restoreAllMocks());
const tmp = () => fs.mkdtemp(join(os.tmpdir(), 'bragstash-fsx-'));

describe('fsx', () => {
  it('writeJsonAtomic leaves no .tmp file behind', async () => {
    const dir = await tmp();
    await writeJsonAtomic(join(dir, 'sub', 'a.json'), { a: 1 });
    expect(await fs.readdir(join(dir, 'sub'))).toEqual(['a.json']);
    expect(JSON.parse(await fs.readFile(join(dir, 'sub', 'a.json'), 'utf8'))).toEqual({ a: 1 });
  });

  it('retries a rename that fails twice with EBUSY', async () => {
    const dir = await tmp();
    const real = fs.rename;
    let calls = 0;
    vi.spyOn(fs, 'rename').mockImplementation(async (...args) => {
      if (calls++ < 2) throw Object.assign(new Error('busy'), { code: 'EBUSY' });
      return real(...args);
    });
    await writeJsonAtomic(join(dir, 'a.json'), { ok: true }, { delayMs: 1 });
    expect(calls).toBe(3);
    expect(await fs.readdir(dir)).toEqual(['a.json']);
  });

  it('gives up after retries and cleans the temp file', async () => {
    const dir = await tmp();
    vi.spyOn(fs, 'rename').mockRejectedValue(Object.assign(new Error('busy'), { code: 'EPERM' }));
    await expect(writeJsonAtomic(join(dir, 'a.json'), {}, { retries: 2, delayMs: 1 })).rejects.toMatchObject({ code: 'EPERM' });
    expect(await fs.readdir(dir)).toEqual([]);
  });

  it('does not retry other errors', async () => {
    const dir = await tmp();
    let calls = 0;
    vi.spyOn(fs, 'rename').mockImplementation(async () => {
      calls++;
      throw Object.assign(new Error('nope'), { code: 'ENOSPC' });
    });
    await expect(writeJsonAtomic(join(dir, 'a.json'), {}, { delayMs: 1 })).rejects.toMatchObject({ code: 'ENOSPC' });
    expect(calls).toBe(1);
  });

  it('readJson parses a BOM-prefixed file', async () => {
    const dir = await tmp();
    await fs.writeFile(join(dir, 'b.json'), '\uFEFF{"a":1}');
    expect(await readJson(join(dir, 'b.json'))).toEqual({ a: 1 });
  });

  it('readJson returns the fallback only for a missing file', async () => {
    const dir = await tmp();
    expect(await readJson(join(dir, 'none.json'), { d: 1 })).toEqual({ d: 1 });
    await expect(readJson(join(dir, 'none.json'))).rejects.toMatchObject({ code: 'ENOENT' });
    await fs.writeFile(join(dir, 'bad.json'), '{oops');
    await expect(readJson(join(dir, 'bad.json'), {})).rejects.toThrow();
  });

  it('listJson returns sorted full paths of .json files, [] if dir is missing', async () => {
    const dir = await tmp();
    await fs.writeFile(join(dir, 'b.json'), '{}');
    await fs.writeFile(join(dir, 'a.json'), '{}');
    await fs.writeFile(join(dir, 'c.txt'), '');
    expect(await listJson(dir)).toEqual([join(dir, 'a.json'), join(dir, 'b.json')]);
    expect(await listJson(join(dir, 'missing'))).toEqual([]);
  });

  it('appendJsonl appends one line per call', async () => {
    const dir = await tmp();
    const f = join(dir, 'state', 'runs.log');
    await appendJsonl(f, { n: 1 });
    await appendJsonl(f, { n: 2 });
    expect((await fs.readFile(f, 'utf8')).split('\n')).toEqual(['{"n":1}', '{"n":2}', '']);
  });

  it('moveFile creates the destination directory', async () => {
    const dir = await tmp();
    await fs.writeFile(join(dir, 'x.json'), '{}');
    await moveFile(join(dir, 'x.json'), join(dir, 'done', 'x.json'));
    expect(await fs.readdir(join(dir, 'done'))).toEqual(['x.json']);
    expect(await fs.readdir(dir)).toEqual(['done']);
  });
});
