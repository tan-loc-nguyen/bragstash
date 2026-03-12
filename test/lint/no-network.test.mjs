import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join, dirname, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

const NET_MODULES = new Set(['http', 'https', 'net', 'tls', 'dgram', 'undici', 'http2']);
const CHILD_ALLOW = [
  /^scripts\/lib\/git-safety\.mjs$/,
  /^scripts\/run-scheduled\.mjs$/,
  /^scripts\/lib\/schedulers\/[^/]+\.mjs$/,
  /^scripts\/lib\/notify\.mjs$/,
  /^scripts\/doctor\.mjs$/,
];
const PLAYWRIGHT_ALLOW = /^scripts\/pdf\.mjs$/;
const SPECIFIER = /(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)['"]([^'"]+)['"]/g;

export function scanSource(rel, src) {
  const problems = [];
  for (const m of src.matchAll(SPECIFIER)) {
    const spec = m[1].replace(/^node:/, '');
    if (NET_MODULES.has(spec)) problems.push(`${rel}: network module "${m[1]}"`);
    if (spec === 'child_process' && !CHILD_ALLOW.some((re) => re.test(rel))) problems.push(`${rel}: child_process outside allow-list`);
    if ((spec === 'playwright' || spec.startsWith('playwright/') || spec === 'playwright-core') && !PLAYWRIGHT_ALLOW.test(rel)) {
      problems.push(`${rel}: playwright outside scripts/pdf.mjs`);
    }
  }
  if (/\bfetch\s*\(/.test(src)) problems.push(`${rel}: fetch(`);
  return problems;
}

function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    return e.isDirectory() ? walk(p) : e.name.endsWith('.mjs') ? [p] : [];
  });
}

describe('scanSource (the lint itself)', () => {
  it('catches a network import', () => {
    expect(scanSource('scripts/x.mjs', "import https from 'node:https';")).toHaveLength(1);
    expect(scanSource('scripts/x.mjs', 'const h = require("http");')).toHaveLength(1);
    expect(scanSource('scripts/x.mjs', "const n = await import('node:net');")).toHaveLength(1);
    expect(scanSource('scripts/x.mjs', "import { request } from 'undici';")).toHaveLength(1);
  });
  it('catches fetch(', () => {
    expect(scanSource('scripts/x.mjs', 'const r = await fetch("http://x");')).not.toHaveLength(0);
  });
  it('enforces the child_process allow-list', () => {
    const src = "import { execFile } from 'node:child_process';";
    expect(scanSource('scripts/ingest.mjs', src)).toHaveLength(1);
    expect(scanSource('scripts/lib/git-safety.mjs', src)).toHaveLength(0);
    expect(scanSource('scripts/lib/schedulers/launchd.mjs', src)).toHaveLength(0);
    expect(scanSource('scripts/doctor.mjs', src)).toHaveLength(0);
  });
  it('allows playwright only in scripts/pdf.mjs', () => {
    const src = "import { chromium } from 'playwright';";
    expect(scanSource('scripts/pdf.mjs', src)).toHaveLength(0);
    expect(scanSource('scripts/lib/other.mjs', src)).toHaveLength(1);
  });
  it('ignores harmless imports', () => {
    expect(scanSource('scripts/x.mjs', "import fs from 'node:fs/promises'; import y from 'js-yaml';")).toEqual([]);
  });
});

describe('scripts/**/*.mjs', () => {
  it('has no network use, no stray child_process, no stray playwright', () => {
    const dir = join(root, 'scripts');
    const files = existsSync(dir) ? walk(dir) : [];
    const problems = files.flatMap((f) => scanSource(relative(root, f).split(sep).join('/'), readFileSync(f, 'utf8')));
    expect(problems).toEqual([]);
  });
});
