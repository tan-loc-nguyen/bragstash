---
name: promotion-case
description: A promotion case arguing the user already operates at the target level, organised by rubric dimension.
purpose: "Argue the user already operates at the target level"
audience: "promotion committee and manager"
audience_scope: internal
group_by: dimension
level: target
window: "since last promotion or collect_from"
length: "2-4 pages; 1-page condensed variant"
required_inputs: [target level]
variants: [full, condensed]
sections:
  - Summary
  - Case by criterion
  - Future direction
  - Praise received
  - Unsupported or conflicting evidence
framing:
  - "Focus on the 3-5 criteria that most separate the current level from the target level."
  - "For each criterion, quote the target-level criterion, then show evidence that the user already does it."
  - "Future direction says what the user will do at the target level and cites the evidence that makes it credible."
  - "The condensed variant keeps the Summary and the three strongest criteria on one page."
uses_fields: [id, title, summary, impact, date, dimensions, kind, role, praise]
---

# Promotion case

Run `node scripts/select.mjs --type promotion-case --level <target>`. Groups are rubric dimensions with the target-level criterion attached.

## Rules for every claim

- Every list item and paragraph cites at least one evidence record as `[[ev:<record-id>]]`, using IDs exactly as `node scripts/select.mjs` returned them.
- A number is allowed only if it measures what changed (cost, users affected, failures, latency, duplication). Never write lines, files, PRs, tests, documents or reviews counts, or anything counting effort or throughput.
- Say what the user did and what it changed. Where a result belongs to a team, say so and state the user's part.
- Do not use the phrases "passionate about", "leveraged", "spearheaded", "results-oriented", "proven track record" or "best practices".
- Put anything the evidence does not support, or that conflicts, under `## Unsupported or conflicting evidence` instead of smoothing it over. Write "None found for this window." if there is nothing.
- Draft into `data/inbox/drafts/`, then run `node scripts/check-output.mjs <draft> --type <name>` and revise until it passes (at most 3 attempts).
