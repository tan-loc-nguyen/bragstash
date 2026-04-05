---
name: self-review
description: A self-review organised by the company rubric dimensions at the user's current level.
purpose: "Answer the review form or summarise the period against the rubric at the current level"
audience: "manager and review committee"
audience_scope: internal
group_by: dimension
level: current
window: "the review period; default since the last review or collect_from"
length: "1-3 pages"
required_inputs: [period, company form questions if any]
sections:
  - Summary
  - Impact by dimension
  - Praise received
  - Unsupported or conflicting evidence
framing:
  - "If the company has a review form, answer its questions in order and map them onto these sections."
  - "Judge against the criteria for the user's current level, quoting the dimension name."
  - "Be plain about gaps; name them rather than padding."
uses_fields: [id, title, summary, impact, date, dimensions, kind, role, praise]
---

# Self-review

Run `node scripts/select.mjs --type self-review --from <date> --to <date>`. Groups are rubric dimensions; write one `###` subsection per dimension that has evidence.

## Rules for every claim

- Every list item and paragraph cites at least one evidence record as `[[ev:<record-id>]]`, using IDs exactly as `node scripts/select.mjs` returned them.
- A number is allowed only if it measures what changed (cost, users affected, failures, latency, duplication). Never write lines, files, PRs, tests, documents or reviews counts, or anything counting effort or throughput.
- Say what the user did and what it changed. Where a result belongs to a team, say so and state the user's part.
- Do not use the phrases "passionate about", "leveraged", "spearheaded", "results-oriented", "proven track record" or "best practices".
- Put anything the evidence does not support, or that conflicts, under `## Unsupported or conflicting evidence` instead of smoothing it over. Write "None found for this window." if there is nothing.
- Draft into `data/inbox/drafts/`, then run `node scripts/check-output.mjs <draft> --type <name>` and revise until it passes (at most 3 attempts).
