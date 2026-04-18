#!/usr/bin/env node
import fs from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { runCli, UsageError } from './lib/cli.mjs';
import { loadProfile, loadTemplate } from './lib/config.mjs';
import { listRecords, readRecord } from './lib/evidence-read.mjs';
import { dataPath } from './lib/paths.mjs';
import { checkDraft } from './lib/output-checks.mjs';
import { splitExternal } from './lib/split-external.mjs';
import { scanText } from './lib/secrets.mjs';
import { localDate } from './lib/select-core.mjs';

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

const exists = (file) => fs.access(file).then(() => true, () => false);

// Writes text atomically (temp file, then a link that fails if the target exists).
// Returns false when the target already exists, so the caller can pick another name.
async function writeNewFile(file, text) {
  const tmp = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  await fs.writeFile(tmp, text);
  try {
    await fs.link(tmp, file);
    return true;
  } catch (err) {
    if (err.code === 'EEXIST') return false;
    if (err.code === 'EPERM' || err.code === 'ENOTSUP' || err.code === 'EXDEV') {
      if (await exists(file)) return false;
      await fs.rename(tmp, file); // filesystem without hard links
      return true;
    }
    throw err;
  } finally {
    await fs.rm(tmp, { force: true });
  }
}

// Saves the document (and its appendix) as <base>.md, or <base>-2.md, <base>-3.md... if taken.
async function saveOutput(dir, base, body, appendix) {
  await fs.mkdir(dir, { recursive: true });
  for (let n = 1; ; n++) {
    const stem = n === 1 ? base : `${base}-${n}`;
    const document = join(dir, `${stem}.md`);
    const appendixFile = join(dir, `${stem}-appendix.md`);
    if (appendix !== null && (await exists(appendixFile))) continue;
    if (!(await writeNewFile(document, body))) continue;
    if (appendix !== null) {
      if (!(await writeNewFile(appendixFile, appendix))) {
        await fs.rm(document, { force: true });
        continue;
      }
      return { document, appendix: appendixFile };
    }
    return { document };
  }
}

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
    if (meta.audience_scope === 'external') ({ document: body, appendix } = splitExternal(body, { evidenceUrls, confidentialDomains: profile.confidential_domains ?? [] }));
    if (!result.pass) body = problemsBlock(result.problems) + body;
    out.saved = await saveOutput(dataPath('output'), `${values.type}-${localDate()}`, body, appendix);
  }
  return out;
});
