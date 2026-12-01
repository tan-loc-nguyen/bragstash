---
name: assess
description: "Show evidence coverage per rubric dimension for a chosen level, with gaps and suggested actions."
uses_fields: [id, dimensions, kind, date, title, source]
---

# Assess

Run each script exactly as written here, as `node "${CLAUDE_PLUGIN_ROOT}/scripts/<name>.mjs"`; it works from any directory.

**Step 1, find the data folder.** Run `node "${CLAUDE_PLUGIN_ROOT}/scripts/cursor.mjs" paths` and use the paths it prints (`data_root`, `profile`, `rubric`, `inbox`, `drafts`, `output`, `sources`, `set_up`). Never use `printenv`, `echo` or `ls` to find the data folder, and never assume `<repo>/data`: a custom `BRAGSTASH_HOME` is only visible through this command. Wherever this skill says `data/`, it means the printed `data_root`. The command always exits 0, so it is safe before setup; `set_up: false` means run `/bragstash:setup`.

1. Run `node "${CLAUDE_PLUGIN_ROOT}/scripts/index.mjs"`. It prints `{records, by_dimension, by_kind}` and refreshes `data/state/index.json`. Exit 3 means run `/bragstash:setup`.
2. Read `data/profile.yml` and `data/rubric.yml`. Ask which level to assess against; default to `target_level` if set, else `level`. It must be one of the rubric `levels`.
3. For each rubric dimension show the criteria for that level and the evidence count from `by_dimension`. A dimension with no records is a gap.
4. For the biggest gaps, run `node "${CLAUDE_PLUGIN_ROOT}/scripts/select.mjs" --type promotion-case --dimension <id> --level <level>` and read the top records to judge whether the evidence actually meets the criteria, not only whether it exists. Cite records as `[[ev:<record-id>]]`.
5. Suggest concrete actions per gap: work to seek out, evidence the tools may have missed (`/bragstash:log`), or tags that may be missing (`/bragstash:tag`). Do not invent evidence.

Counts show coverage, not quality. Never present a count of records as a measure of the person's output.
