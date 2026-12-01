#!/usr/bin/env node
import fs from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { marked } from 'marked';
import { chromium } from 'playwright';
import { runCli, UsageError } from './lib/cli.mjs';
import { repoRoot } from './lib/paths.mjs';

const CSS = `
  body { font-family: -apple-system, "Segoe UI", Helvetica, Arial, sans-serif; font-size: 11pt; line-height: 1.5; color: #1a1a1a; }
  h1 { font-size: 20pt; margin: 0 0 0.4em; } h2 { font-size: 14pt; margin: 1.2em 0 0.4em; border-bottom: 1px solid #ccc; padding-bottom: 2px; }
  h3 { font-size: 12pt; margin: 1em 0 0.3em; } li { margin: 0.2em 0; } blockquote { margin: 0.6em 0; padding-left: 1em; border-left: 3px solid #ccc; color: #444; }
  code { font-size: 9.5pt; background: #f3f3f3; padding: 0 3px; }`;

export function markdownToHtml(markdown) {
  const body = marked.parse(String(markdown).replace(/^﻿/, ''));
  return `<!doctype html><html><head><meta charset="utf-8"><style>${CSS}</style></head><body>${body}</body></html>`;
}

export function browserAvailable() {
  try {
    return fs.existsSync(chromium.executablePath());
  } catch {
    return false;
  }
}

export async function renderPdf(inputPath, outputPath) {
  // The plugin's own Playwright, so the browser matches the version it expects (npx would fetch the latest).
  const cli = join(repoRoot(), 'node_modules', 'playwright', 'cli.js');
  if (!browserAvailable()) throw new Error(`Playwright Chromium is not installed. Run: node "${cli}" install chromium`);
  const html = markdownToHtml(fs.readFileSync(inputPath, 'utf8'));
  const browser = await chromium.launch();
  try {
    // Scripts off and every non-inline request blocked: the draft is rendered, nothing is fetched or run.
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    await page.route('**/*', (route) => (/^(data|about):/.test(route.request().url()) ? route.continue() : route.abort()));
    await page.setContent(html, { waitUntil: 'load' });
    await page.pdf({ path: outputPath, format: 'A4', margin: { top: '0.6in', right: '0.6in', bottom: '0.6in', left: '0.6in' }, printBackground: true });
  } finally {
    await browser.close();
  }
  return outputPath;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runCli(async () => {
    const [input, output, ...rest] = process.argv.slice(2);
    if (!input || !output || rest.length) throw new UsageError('usage: pdf.mjs <in.md> <out.pdf>');
    if (!fs.existsSync(input)) throw new UsageError(`cannot read input: ${input}`);
    await renderPdf(input, output);
    return { pdf: resolve(output) };
  });
}
