---
name: story
description: "Build a STAR+R story from stored evidence and append it to data/stories.md."
uses_fields: [id, title, summary, impact, date, kind, role, dimensions, related_keys]
---

# Story

Run each script exactly as written here, as `node "${CLAUDE_PLUGIN_ROOT}/scripts/<name>.mjs"`; it works from any directory.

**Step 1, find the data folder.** Run `node "${CLAUDE_PLUGIN_ROOT}/scripts/cursor.mjs" paths` and use the paths it prints (`data_root`, `profile`, `rubric`, `inbox`, `drafts`, `output`, `sources`, `set_up`). Never use `printenv`, `echo` or `ls` to find the data folder, and never assume `<repo>/data`: a custom `BRAGSTASH_HOME` is only visible through this command. Wherever this skill says `data/`, it means the printed `data_root`. The command always exits 0, so it is safe before setup; `set_up: false` means run `/bragstash:setup`.

1. Ask which piece of work, or which competency, the story is for. Find candidate records with `node "${CLAUDE_PLUGIN_ROOT}/scripts/select.mjs" --type interview-stories` (add `--dimension <id>` or `--from`/`--to`). Show the top clusters and let the user choose. One piece of work seen in several tools is one cluster.
2. Ask the questions the evidence cannot answer, one at a time: the situation and the stake, what was the user's own part, what was tried and why, the result, and what they would do differently (Reflection).
3. Write the story as STAR+R, in the user's first person, short:
   - **Situation**, **Task**, **Action** (the user's part, not the team's), **Result** (outcome numbers that measure what changed, never lines, files, PR counts, tests or documents), **Reflection**.
   - Cite supporting records as `[[ev:<record-id>]]` using ids exactly as `select.mjs` returned them. Anything the user told you that no record supports goes in a line marked "Not in the evidence".
4. Show it, revise with the user, then append to `data/stories.md` (create it if absent) under a heading with the story title and date. Never overwrite earlier stories.

This file is private to the user and is never part of a shareable document. When a story is reused in an external document, `/bragstash:generate` generalizes it.
