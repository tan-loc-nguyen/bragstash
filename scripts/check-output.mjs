#!/usr/bin/env node
import fs from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { runCli, UsageError } from './lib/cli.mjs';
import { loadProfile, loadTemplate } from './lib/config.mjs';
import { listRecords, readRecord } from './lib/evidence-read.mjs';
import { dataPath } from './lib/paths.mjs';
import { checkDraft } from './lib/output-checks.mjs';
import { splitExternal } from './lib/split-external.mjs';
import { scanText } from './lib/secrets.mjs';

function parse() {
  try {
    return parseArgs({
      options: { type: { type: 'string' }, save: { type: 'boolean' }, force: { type: 'boolean' } },
      allowPositionals: true,
    });
  } catch (err) {
    throw new UsageError(err.message);
  }
}

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

// The shareable text never repeats a confidential term, so its Problems block drops messages for `external`.
function problemsBlock(problems) {
  const lines = problems.map((p) => `> - ${p.rule} (line ${p.line}): ${p.rule === 'external' ? 'confidential content, see check-output' : p.message}`);
  return ['> Problems:', ...lines, '', ''].join('\n');
}

runCli(async () => {
  const { values, positionals } = parse();
  if (positionals.length !== 1) throw new UsageError('usage: check-output.mjs <draft.md> --type <type> [--save] [--force]');
  if (!values.type) throw new UsageError('--type is required');

  let markdown;
  try {
    markdown = await fs.readFile(positionals[0], 'utf8');
  } catch {
    throw new UsageError(`cannot read draft: ${positionals[0]}`);
  }
  let meta;
  try {
    ({ meta } = await loadTemplate(values.type));
  } catch (err) {
    if (/template not found|invalid template name/.test(err.message)) throw new UsageError(err.message);
    throw err;
  }

  const profile = await loadProfile();
  const evidenceUrls = (await listRecords()).map((r) => r.url).filter(Boolean);
  const result = await checkDraft(markdown, meta, { profile, resolveId: readRecord, scanText, evidenceUrls });
  if (!result.pass) process.exitCode = 1;

  const out = { pass: result.pass, problems: result.problems };
  if (values.save && (result.pass || values.force)) {
    let body = markdown.replace(/^﻿/, '');
    let appendix = null;
    if (meta.audience_scope === 'external') ({ document: body, appendix } = splitExternal(body));
    if (!result.pass) body = problemsBlock(result.problems) + body;
    const base = `${values.type}-${today()}`;
    await fs.mkdir(dataPath('output'), { recursive: true });
    const document = dataPath('output', `${base}.md`);
    await fs.writeFile(document, body);
    out.saved = { document };
    if (appendix !== null) {
      out.saved.appendix = dataPath('output', `${base}-appendix.md`);
      await fs.writeFile(out.saved.appendix, appendix);
    }
  }
  return out;
});
