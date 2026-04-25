import fs from 'node:fs/promises';
import { join } from 'node:path';

// Map<posix relative path, {size, mtimeMs}> of every file under root. Empty if root is missing.
export async function snapshot(root) {
  const map = new Map();
  async function walk(dir, rel) {
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch (err) {
      if (err.code === 'ENOENT') return;
      throw err;
    }
    for (const e of entries) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) await walk(join(dir, e.name), r);
      else if (e.isFile()) {
        try {
          const { size, mtimeMs } = await fs.stat(join(dir, e.name));
          map.set(r, { size, mtimeMs });
        } catch (err) {
          if (err.code !== 'ENOENT') throw err; // vanished mid-walk
        }
      }
    }
  }
  await walk(root, '');
  return map;
}

// Paths added, removed or modified between two snapshots that fall outside every allowed prefix.
export function changedOutside(before, after, allowedPrefixes) {
  const changed = new Set();
  for (const [p, a] of after) {
    const b = before.get(p);
    if (!b || b.size !== a.size || b.mtimeMs !== a.mtimeMs) changed.add(p);
  }
  for (const p of before.keys()) if (!after.has(p)) changed.add(p);
  return [...changed].filter((p) => !allowedPrefixes.some((pre) => p.startsWith(pre))).sort();
}
