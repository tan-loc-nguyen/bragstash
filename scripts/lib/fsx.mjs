import fs from 'node:fs/promises';
import { dirname, join, basename } from 'node:path';
import { randomBytes } from 'node:crypto';

const RETRYABLE = new Set(['EPERM', 'EBUSY', 'EACCES']);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Windows briefly locks files that antivirus or an indexer is scanning.
async function renameWithRetry(from, to, retries, delayMs) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fs.rename(from, to);
    } catch (err) {
      if (!RETRYABLE.has(err.code) || attempt >= retries) throw err;
      await sleep(delayMs);
    }
  }
}

export async function writeJsonAtomic(file, value, { retries = 5, delayMs = 50 } = {}) {
  const dir = dirname(file);
  await fs.mkdir(dir, { recursive: true });
  const tmp = join(dir, `.${basename(file)}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`);
  try {
    await fs.writeFile(tmp, JSON.stringify(value, null, 2) + '\n');
    await renameWithRetry(tmp, file, retries, delayMs);
  } catch (err) {
    await fs.rm(tmp, { force: true });
    throw err;
  }
}

// Returns `fallback` only when the file does not exist. Malformed JSON still throws.
export async function readJson(file, fallback) {
  let text;
  try {
    text = await fs.readFile(file, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT' && fallback !== undefined) return fallback;
    throw err;
  }
  return JSON.parse(text.replace(/^\uFEFF/, ''));
}

// Full paths of the *.json files directly in `dir`, sorted. [] if the directory is missing.
export async function listJson(dir) {
  let names;
  try {
    names = await fs.readdir(dir);
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }
  return names.filter((n) => n.endsWith('.json')).sort().map((n) => join(dir, n));
}

export async function appendJsonl(file, obj) {
  await fs.mkdir(dirname(file), { recursive: true });
  await fs.appendFile(file, JSON.stringify(obj) + '\n');
}

export async function moveFile(from, to) {
  await fs.mkdir(dirname(to), { recursive: true });
  try {
    await renameWithRetry(from, to, 5, 50);
  } catch (err) {
    if (err.code !== 'EXDEV') throw err;
    await fs.copyFile(from, to);
    await fs.rm(from);
  }
}
