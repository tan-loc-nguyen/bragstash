import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import { join } from 'node:path';
import { readRecord, listRecords } from '../../scripts/lib/evidence-read.mjs';
import { writeJsonAtomic } from '../../scripts/lib/fsx.mjs';
import { evidenceFile } from '../../scripts/lib/ids.mjs';
import { dataPath } from '../../scripts/lib/paths.mjs';

const saved = process.env.BRAGSTASH_HOME;
beforeEach(async () => {
  process.env.BRAGSTASH_HOME = await fs.mkdtemp(join(os.tmpdir(), 'bragstash-ev-'));
});
afterEach(() => {
  if (saved === undefined) delete process.env.BRAGSTASH_HOME;
  else process.env.BRAGSTASH_HOME = saved;
});

const put = (id, source) => writeJsonAtomic(dataPath(evidenceFile({ id, source })), { id, source });

describe('evidence-read', () => {
  it('reads one record by id, null when absent', async () => {
    await put('github:a/b#1', 'github');
    expect(await readRecord('github:a/b#1')).toEqual({ id: 'github:a/b#1', source: 'github' });
    expect(await readRecord('github:a/b#2')).toBeNull();
    expect(await readRecord('../../etc:passwd')).toBeNull();
  });

  it('lists all records, optionally by source; empty when no evidence dir', async () => {
    expect(await listRecords()).toEqual([]);
    await put('github:a/b#1', 'github');
    await put('jira:PROJ-1', 'jira');
    expect((await listRecords()).map((r) => r.id).sort()).toEqual(['github:a/b#1', 'jira:PROJ-1']);
    expect((await listRecords({ source: 'jira' })).map((r) => r.id)).toEqual(['jira:PROJ-1']);
  });
});
