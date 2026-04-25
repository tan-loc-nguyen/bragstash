import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export async function tmpHome() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bragstash-p4-'));
  process.env.BRAGSTASH_HOME = dir;
  return dir;
}

export async function cleanup(dir) {
  delete process.env.BRAGSTASH_HOME;
  await fs.rm(dir, { recursive: true, force: true });
}

// Minimal XML well-formedness check: balanced tags, ignoring declarations, doctype and comments.
export function assertWellFormed(xml) {
  const stack = [];
  const re = /<(\/?)([A-Za-z_][\w:.-]*)((?:\s+[\w:.-]+\s*=\s*"[^"]*")*)\s*(\/?)>/g;
  const stripped = xml.replace(/<\?[\s\S]*?\?>/g, '').replace(/<!--[\s\S]*?-->/g, '').replace(/<!DOCTYPE[^>]*>/g, '');
  let last = 0;
  for (const m of stripped.matchAll(re)) {
    const between = stripped.slice(last, m.index);
    if (/[<>]/.test(between)) throw new Error(`stray angle bracket near: ${between.slice(0, 40)}`);
    last = m.index + m[0].length;
    const [, close, name, , selfClose] = m;
    if (selfClose) continue;
    if (close) {
      const open = stack.pop();
      if (open !== name) throw new Error(`mismatched </${name}>, expected </${open}>`);
    } else stack.push(name);
  }
  if (/[<>]/.test(stripped.slice(last))) throw new Error('stray angle bracket at end');
  if (stack.length) throw new Error(`unclosed: ${stack.join(',')}`);
  return true;
}

export function xmlUnescape(s) {
  return s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
}
