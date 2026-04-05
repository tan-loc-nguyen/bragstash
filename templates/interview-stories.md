---
name: interview-stories
description: STAR stories for interviews, generalised so nothing confidential leaves the company.
purpose: "Turn strong evidence into Situation, Task, Action, Result stories for interviews"
audience: "interviewers at other companies"
audience_scope: external
group_by: story
level: none
window: "the last 2-3 years"
length: "4-8 stories of 150-250 words"
required_inputs: [optional target job description]
sections:
  - Stories
  - Unsupported or conflicting evidence
framing:
  - "One story per cluster. Use bold Situation, Task, Action and Result labels, each citing evidence."
  - "Generalise internal codenames, customer names, unreleased features and internal figures. Keep the shape of the impact, for example 'cut third-party spend to zero'."
  - "If a target job description is given, order the stories by relevance to it."
  - "Evidence IDs go into a private appendix on save; they never reach the shareable document."
uses_fields: [id, title, summary, impact, date, kind, role]
---

# Interview stories

Run `node scripts/select.mjs --type interview-stories --from <date> --to <date>`. Each group is one cluster of related work.

## Rules for every claim

- Every list item and paragraph cites at least one evidence record as `[[ev:<record-id>]]`, using IDs exactly as `node scripts/select.mjs` returned them.
- A number is allowed only if it measures what changed (cost, users affected, failures, latency, duplication). Never write lines, files, PRs, tests, documents or reviews counts, or anything counting effort or throughput.
- Say what the user did and what it changed. Where a result belongs to a team, say so and state the user's part.
- Do not use the phrases "passionate about", "leveraged", "spearheaded", "results-oriented", "proven track record" or "best practices".
- Put anything the evidence does not support, or that conflicts, under `## Unsupported or conflicting evidence` instead of smoothing it over. Write "None found for this window." if there is nothing.
- Draft into `data/inbox/drafts/`, then run `node scripts/check-output.mjs <draft> --type <name>` and revise until it passes (at most 3 attempts).

External rules: never write a term from `profile.confidential_terms`, a domain from `profile.confidential_domains`, or any evidence URL. `node scripts/check-output.mjs` fails the draft if you do.
