---
name: help
description: "Show the bragstash menu and any collection runs that failed or were missed and are not yet acknowledged."
---

# bragstash help

Run commands from the bragstash repo root.

1. Run `node scripts/runs.mjs unacked`. If it exits 3, say "bragstash is not set up — run /bragstash:setup" and show only the menu below.
2. If `runs` is not empty, list each run first and say it needs attention: the run time, the sources with `status: failed` and their `error`, and any `missed` entry (a scheduled slot that did not run). Offer `/bragstash:runs` to read the history and acknowledge.
3. Show the menu:

| Command | What it does |
|---|---|
| `/bragstash:setup` | First-time setup, re-runnable |
| `/bragstash:collect` | Pull new evidence from your connectors |
| `/bragstash:schedule` | Turn unattended collection on or off, or show its status |
| `/bragstash:generate <type>` | Digest, self-review, promotion case, PIP response, interview stories, resume bullets, design case study, or your own template |
| `/bragstash:assess` | Evidence coverage per rubric dimension, with gaps |
| `/bragstash:tag` | Re-run rule tagging, `tag ai` for AI tagging, or tag a record by hand |
| `/bragstash:log` | Record work the tools do not capture: incidents, mentoring, talks, 1:1 feedback |
| `/bragstash:story` | Build a STAR+R story into `data/stories.md` |
| `/bragstash:import-review` | Bring in a past performance review from `data/inputs/` |
| `/bragstash:runs` | Collection run history and acknowledging failures |
| `/bragstash:doctor` | Health check |

Do not read evidence files. This skill only runs `runs.mjs unacked`.
