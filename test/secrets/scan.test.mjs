import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scanText } from '../../scripts/lib/secrets.mjs';

const fx = join(dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', 'secrets');
// Positive fixtures hold a § split marker so no token-shaped literal is committed; strip it here.
const load = (dir, f) => readFileSync(join(fx, dir, f), 'utf8').replaceAll('§', '');
const files = (dir) => readdirSync(join(fx, dir)).filter((f) => f.endsWith('.txt'));

describe('scanText positives', () => {
  it.each(files('positive'))('%s is caught and fully redacted', async (f) => {
    const text = load('positive', f);
    const expected = f.replace(/\.txt$/, '');
    const { redacted, findings, unredactable } = await scanText(text);
    expect(findings.length).toBeGreaterThanOrEqual(1);
    expect(findings.map((x) => x.rule)).toContain(expected);
    expect(unredactable).toBe(false);
    expect(redacted).toContain('[REDACTED:');
    for (const x of findings) expect(redacted).not.toContain(text.slice(x.start, x.end));
  });

  it('has a fixture per required class', () => {
    expect(files('positive').length).toBeGreaterThanOrEqual(11);
  });
});

describe('scanText negatives', () => {
  it.each(files('negative'))('%s gives no findings', async (f) => {
    const text = load('negative', f);
    const r = await scanText(text);
    expect(r.findings).toEqual([]);
    expect(r.redacted).toBe(text);
  });
});

describe('scanText behaviour', () => {
  it('leaves no partial secret and keeps surrounding text', async () => {
    const secret = 'gh' + 'p_a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8';
    const { redacted } = await scanText(`before ${secret} after`);
    expect(redacted).toMatch(/^before \[REDACTED:[\w-]+\] after$/);
  });

  it('only redacts the value of an assignment', async () => {
    const { redacted } = await scanText('password = "correct-horse-battery"');
    expect(redacted).toContain('password');
    expect(redacted).not.toContain('correct-horse');
  });

  it.each([
    ['password = "correct horse battery staple"', 'correct horse battery staple'],
    ['password=Ab;c12345XYZ', 'Ab;c12345XYZ'],
    ['password: "pa,ss;word123"', 'pa,ss;word123'],
    ["secret = 'single quoted phrase'", 'single quoted phrase'],
    ['{"token":"abc def ghi jkl"}', 'abc def ghi jkl'],
    ["secret: 'it\\'s a long phrase'", "it\\'s a long phrase"],
    ['password: "abc\\"def ghi jkl"', 'abc\\"def ghi jkl'],
    ['password = `back tick words`', 'back tick words'],
  ])('redacts the whole value of %s', async (text, value) => {
    const { redacted } = await scanText(text);
    expect(redacted).not.toContain(value);
    for (const frag of value.split(/[\s;,']+/).filter((w) => w.length >= 4)) expect(redacted).not.toContain(frag);
    expect(redacted).toContain('[REDACTED:credential-assignment]');
  });

  it('scans a 1 MB hyphen-dense string quickly', async () => {
    const t0 = Date.now();
    await scanText('a-'.repeat(512 * 1024));
    await scanText('password-'.repeat(100 * 1024));
    expect(Date.now() - t0).toBeLessThan(2000);
  });

  it('does not match its own redaction token', async () => {
    const line = 'Redaction token: `[REDACTED:<rule-id>]`';
    expect((await scanText(line)).findings).toEqual([]);
    for (const t of ['token = "[REDACTED:x]"', "secret: '[REDACTED:x]'", 'password = `[REDACTED:x]`', 'api_key=[REDACTED:x]']) {
      expect((await scanText(t)).findings).toEqual([]);
    }
  });

  it('is idempotent on redacted output', async () => {
    const first = await scanText('api_key = "n0rthw1nd-fake-k3y-value" and DB postgres://u:pw12345@h/db');
    const second = await scanText(first.redacted);
    expect(second.findings).toEqual([]);
    expect(second.redacted).toBe(first.redacted);
  });

  it('redacts an unterminated private key to the end', async () => {
    const text = 'x -----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkqhkiG9w0BAQEFAASC';
    const { redacted } = await scanText(text);
    expect(redacted).not.toContain('MIIEvQ');
  });

  it('handles empty text', async () => {
    expect(await scanText('')).toEqual({ redacted: '', findings: [], unredactable: false });
  });
});
