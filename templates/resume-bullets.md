---
name: resume-bullets
description: Resume bullets built from the same evidence as the interview stories, generalised for outside readers.
purpose: "Short, outcome-first resume bullets the user can paste into a CV"
audience: "recruiters and hiring managers"
audience_scope: external
group_by: story
level: none
window: "the last 2-3 years"
length: "one line per bullet, 2-4 bullets per role"
required_inputs: [optional target job description]
sections:
  - Bullets
  - Unsupported or conflicting evidence
framing:
  - "Start each bullet with the outcome, then what the user did. No effort counts."
  - "Generalise internal codenames, customer names, unreleased features and internal figures."
  - "Keep each bullet to one line of about 25 words."
uses_fields: [id, title, summary, impact, date, kind, role]
---

# Resume bullets

Run `node scripts/select.mjs --type resume-bullets --from <date> --to <date>`. Each group is one cluster; write at most one bullet per cluster.

## Rules for every claim

- Every list item and paragraph cites at least one evidence record as `[[ev:<record-id>]]`, using IDs exactly as `node scripts/select.mjs` returned them.
- A number is allowed only if it measures what changed (cost, users affected, failures, latency, duplication). Never write lines, files, PRs, tests, documents or reviews counts, or anything counting effort or throughput.
- Say what the user did and what it changed. Where a result belongs to a team, say so and state the user's part.
- Do not use the phrases "passionate about", "leveraged", "spearheaded", "results-oriented", "proven track record" or "best practices".
- Put anything the evidence does not support, or that conflicts, under `## Unsupported or conflicting evidence` instead of smoothing it over. Write "None found for this window." if there is nothing.
- Draft into `data/inbox/drafts/`, then run `node scripts/check-output.mjs <draft> --type <name>` and revise until it passes (at most 3 attempts).

External rules: never write a term from `profile.confidential_terms`, a domain from `profile.confidential_domains`, or any evidence URL.
