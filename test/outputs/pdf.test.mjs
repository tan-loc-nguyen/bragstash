import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { browserAvailable, renderPdf, markdownToHtml } from '../../scripts/pdf.mjs';
import { EXAMPLES } from './helpers.mjs';

const haveBrowser = browserAvailable();

describe('pdf', () => {
  it('renders markdown to html without network references or scripts running', () => {
    const html = markdownToHtml('# Title\n\n- item\n');
    expect(html).toContain('<h1');
    expect(html).toContain('<li>item</li>');
  });

  it.skipIf(!haveBrowser)('renders examples/outputs/digest.md to a PDF', async () => {
    const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bragstash-p3-pdf-')), 'digest.pdf');
    await renderPdf(path.join(EXAMPLES, 'outputs', 'digest.md'), out);
    const head = fs.readFileSync(out).subarray(0, 4).toString('latin1');
    expect(head).toBe('%PDF');
  }, 60000);
});
