---
name: digest
description: A dated digest of recent work for 1:1s and retros, grouped by week or month.
purpose: "Give the user an accurate, citable recap of a period to bring to a 1:1 or retro"
audience: "the user and their manager"
audience_scope: internal
group_by: time
level: none
window: "the requested window; default the last 4 weeks"
length: "1-2 pages"
required_inputs: [window]
sections:
  - Summary
  - Work by period
  - Praise received
  - Unsupported or conflicting evidence
  - Anything the tools missed?
framing:
  - "Lead each period with the outcome, then what the user did."
  - "Show praise separately; it is not evidence of output."
  - "End with the section 'Anything the tools missed?' and ask the user what is missing. Route their answers to /bragstash:log."
uncited_sections: ["Anything the tools missed?"]
uses_fields: [id, title, summary, impact, date, kind, role, praise]
---

# Digest

Run `node scripts/select.mjs --type digest --from <date> --to <date>`, then draft from the groups it returns (one per week for windows up to 8 weeks, otherwise one per month). Use `top` to lead each cluster.

## Rules for every claim

- Every list item and paragraph cites at least one evidence record as `[[ev:<record-id>]]`, using IDs exactly as `node scripts/select.mjs` returned them.
- A number is allowed only if it measures what changed (cost, users affected, failures, latency, duplication). Never write lines, files, PRs, tests, documents or reviews counts, or anything counting effort or throughput.
- Say what the user did and what it changed. Where a result belongs to a team, say so and state the user's part.
- Do not use the phrases "passionate about", "leveraged", "spearheaded", "results-oriented", "proven track record" or "best practices".
- Put anything the evidence does not support, or that conflicts, under `## Unsupported or conflicting evidence` instead of smoothing it over. Write "None found for this window." if there is nothing.
- Draft into `data/inbox/drafts/`, then run `node scripts/check-output.mjs <draft> --type <name>` and revise until it passes (at most 3 attempts).

## Ending

The last section must be `## Anything the tools missed?`. Ask the user what work, praise or context the connected tools could not see, and tell them to answer through `/bragstash:log`. This section is the only one besides the unsupported section that needs no citations.
