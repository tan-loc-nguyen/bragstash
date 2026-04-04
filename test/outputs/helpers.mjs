import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const EXAMPLES = path.join(ROOT, 'examples');
export const TYPES = ['digest', 'self-review', 'promotion-case', 'pip-response', 'interview-stories', 'resume-bullets', 'design-case-study'];

// A temp BRAGSTASH_HOME holding a copy of examples/stash plus the example profile and rubric.
export function makeHome() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'bragstash-p3-'));
  fs.cpSync(path.join(EXAMPLES, 'stash', 'evidence'), path.join(home, 'evidence'), { recursive: true });
  fs.copyFileSync(path.join(EXAMPLES, 'profile.yml'), path.join(home, 'profile.yml'));
  fs.copyFileSync(path.join(EXAMPLES, 'rubric.yml'), path.join(home, 'rubric.yml'));
  return home;
}

export function readEvidence() {
  const out = [];
  const dir = path.join(EXAMPLES, 'stash', 'evidence');
  for (const s of fs.readdirSync(dir)) {
    for (const f of fs.readdirSync(path.join(dir, s))) out.push(JSON.parse(fs.readFileSync(path.join(dir, s, f), 'utf8')));
  }
  return out;
}
