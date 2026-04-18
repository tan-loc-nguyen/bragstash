---
name: pip-response
description: A point-by-point response to a performance improvement plan, with dated evidence and a measured tone.
purpose: "Respond to each stated concern with dated, factual evidence"
audience: "manager and HR"
audience_scope: internal
group_by: concern
level: none
window: "the PIP period plus the six months before it"
length: "2-4 pages"
required_inputs: [the PIP document or its list of concerns, deadline]
sections:
  - Concerns raised
  - Point-by-point response
  - Unsupported or conflicting evidence
framing:
  - "Answer each concern in the order given, with dated evidence; do not argue about intent."
  - "Keep a measured, factual tone. Concede what the evidence supports the other side on."
  - "State the deadline and what the user will do before it."
  - "Include the line: This document is career guidance, not legal advice."
uncited_sections: ["Concerns raised"]
required_lines: ["This document is career guidance, not legal advice."]
uses_fields: [id, title, summary, impact, date, kind, role, praise]
---

# PIP response

Write the concerns, one per line, into a file and run `node scripts/select.mjs --type pip-response --concerns <file>`. Groups are concerns matched to evidence by keyword; a concern with no clusters has no evidence and belongs in the unsupported section.

The document must contain this exact line:

This document is career guidance, not legal advice.

## Rules for every claim

- Every list item and paragraph cites at least one evidence record as `[[ev:<record-id>]]`, using IDs exactly as `node scripts/select.mjs` returned them.
- A number is allowed only if it measures what changed (cost, users affected, failures, latency, duplication). Never write lines, files, PRs, tests, documents or reviews counts, or anything counting effort or throughput.
- Say what the user did and what it changed. Where a result belongs to a team, say so and state the user's part.
- Do not use the phrases "passionate about", "leveraged", "spearheaded", "results-oriented", "proven track record" or "best practices".
- Put anything the evidence does not support, or that conflicts, under `## Unsupported or conflicting evidence` instead of smoothing it over. Write "None found for this window." if there is nothing.
- Draft into `data/inbox/drafts/`, then run `node scripts/check-output.mjs <draft> --type <name>` and revise until it passes (at most 3 attempts).
