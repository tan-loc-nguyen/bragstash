import { dataPath } from './paths.mjs';
import { readJson, listJson } from './fsx.mjs';
import { evidenceFile } from './ids.mjs';
import fs from 'node:fs/promises';

const SOURCE = /^[a-z][a-z0-9-]*$/;

export async function readRecord(id) {
  const source = String(id).split(':')[0];
  if (!SOURCE.test(source)) return null;
  const record = await readJson(dataPath(evidenceFile({ id, source })), null);
  return record && record.id === id ? record : null;
}

export async function listRecords({ source } = {}) {
  let sources;
  if (source) sources = SOURCE.test(source) ? [source] : [];
  else {
    try {
      const entries = await fs.readdir(dataPath('evidence'), { withFileTypes: true });
      sources = entries.filter((e) => e.isDirectory()).map((e) => e.name).sort();
    } catch (err) {
      if (err.code === 'ENOENT') return [];
      throw err;
    }
  }
  const records = [];
  for (const s of sources) {
    for (const file of await listJson(dataPath('evidence', s))) records.push(await readJson(file));
  }
  return records;
}
