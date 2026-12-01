---
name: help
description: "Show the bragstash menu and any collection runs that failed or were missed and are not yet acknowledged."
---

# bragstash help

Run each script exactly as written here, as `node "${CLAUDE_PLUGIN_ROOT}/scripts/<name>.mjs"`; it works from any directory.

**Step 1, find the data folder.** Run `node "${CLAUDE_PLUGIN_ROOT}/scripts/cursor.mjs" paths` and use the paths it prints (`data_root`, `profile`, `rubric`, `inbox`, `drafts`, `output`, `sources`, `set_up`). Never use `printenv`, `echo` or `ls` to find the data folder, and never assume `<repo>/data`: a custom `BRAGSTASH_HOME` is only visible through this command. Wherever this skill says `data/`, it means the printed `data_root`. The command always exits 0, so it is safe before setup; `set_up: false` means run `/bragstash:setup`.

1. Run `node "${CLAUDE_PLUGIN_ROOT}/scripts/runs.mjs" unacked`.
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
| `/bragstash:uninstall` | Remove the scheduled job, and your stash if you choose, before uninstalling the plugin |

Do not read evidence files. This skill only runs `runs.mjs unacked`.
