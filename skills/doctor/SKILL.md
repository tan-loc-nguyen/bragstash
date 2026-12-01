---
name: doctor
description: "Check the bragstash setup end to end, including git safety, schema, schedule, recent runs and whether each connector answers."
---

# Doctor

Run each script exactly as written here, as `node "${CLAUDE_PLUGIN_ROOT}/scripts/<name>.mjs"`; it works from any directory.

**Step 1, find the data folder.** Run `node "${CLAUDE_PLUGIN_ROOT}/scripts/cursor.mjs" paths` and use the paths it prints (`data_root`, `profile`, `rubric`, `inbox`, `drafts`, `output`, `sources`, `set_up`). Never use `printenv`, `echo` or `ls` to find the data folder, and never assume `<repo>/data`: a custom `BRAGSTASH_HOME` is only visible through this command. Wherever this skill says `data/`, it means the printed `data_root`. The command always exits 0, so it is safe before setup; `set_up: false` means run `/bragstash:setup`.

1. Run `node "${CLAUDE_PLUGIN_ROOT}/scripts/doctor.mjs"`. It exits 1 when any check is `fail`, which is expected output, not an error to retry. Show every check as `ok`, `warn` or `fail` with its message, `fail` first.
2. Explain what to do for each non-ok check:
   - `git-tracked-data` fail: `git rm --cached` the listed files. Data must never be committed. A warn means this is not a git checkout, so git cannot protect `data/`.
   - `hooks-path` warn: run `node "${CLAUDE_PLUGIN_ROOT}/scripts/init-data.mjs"`.
   - `user-allow-rules` warn: the user's own Claude settings have broad allow rules or an `auto` or `bypassPermissions` default. Scheduled runs force `dontAsk`, but the user's allow rules still apply to them. Suggest narrowing them. Never edit the user's settings without being asked.
   - `schema` fail: show the files and problems with `node "${CLAUDE_PLUGIN_ROOT}/scripts/validate.mjs"`. An exit code 3 means run `/bragstash:setup`.
   - `schedule`, `recent-runs`, `quarantine`: point to `/bragstash:schedule`, `/bragstash:runs`, and the files in `data/inbox/quarantine/` (a secret was detected; delete them after checking).
3. **Connector reachability** is checked here, not by the script. Read `data/state/headless.json` and, for each entry of `mapped_servers`, make one trivial read-only call through that server (for example list one repo, one project or one channel from the profile's scopes). Report `ok` or `fail` per source. A server that does not answer needs re-authorizing or `/bragstash:setup`. Never call a write tool.
4. Optional, only if the user asks for a full reconcile: run `node "${CLAUDE_PLUGIN_ROOT}/scripts/doctor.mjs" --reconcile`. It lists records whose URL cannot be checked offline. Spot-check a few through the connector and report links that no longer resolve. Do not change records.

Doctor never writes to `data/evidence/`.
