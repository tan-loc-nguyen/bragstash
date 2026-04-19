---
name: design-case-study
description: A portfolio case study for one project, from problem to outcome, with image placeholders.
purpose: "Tell the story of one project for a portfolio, without confidential specifics"
audience: "portfolio readers and hiring managers"
audience_scope: external
group_by: project
level: none
window: "the project's dates"
length: "600-900 words"
required_inputs: [project to feature]
sections:
  - Problem
  - Role
  - Process
  - Outcome
  - Unsupported or conflicting evidence
framing:
  - "Follow Problem, Role, Process, Outcome; keep Role to the user's own part."
  - "Mark where images belong with a line like [IMAGE: before and after of the error state]; these placeholders need no citation."
  - "Generalise internal codenames, customer names, unreleased features and internal figures."
uses_fields: [id, title, summary, impact, date, kind, role]
---

# Design case study

Run `node scripts/select.mjs --type design-case-study --from <date> --to <date>`. Choose the cluster group for the project being featured.

## Rules for every claim

- Every list item and paragraph cites at least one evidence record as `[[ev:<record-id>]]`, using IDs exactly as `node scripts/select.mjs` returned them.
- A number is allowed only if it measures what changed (cost, users affected, failures, latency, duplication). Never write lines, files, PRs, tests, documents or reviews counts, or anything counting effort or throughput.
- Say what the user did and what it changed. Where a result belongs to a team, say so and state the user's part.
- Do not use the phrases "passionate about", "leveraged", "spearheaded", "results-oriented", "proven track record" or "best practices".
- Put anything the evidence does not support, or that conflicts, under `## Unsupported or conflicting evidence` instead of smoothing it over. Write "None found for this window." if there is nothing.
- Draft into `data/inbox/drafts/`, then run `node scripts/check-output.mjs <draft> --type <name>` and revise until it passes (at most 3 attempts).

External rules: never write a term from `profile.confidential_terms`, a domain from `profile.confidential_domains`, or any evidence URL.
