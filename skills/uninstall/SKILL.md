---
name: uninstall
description: "Remove what bragstash leaves behind before uninstalling the plugin: the scheduled job, and, only if the user asks, the stash folder itself."
---

# Uninstall

Run each script exactly as written here, as `node "${CLAUDE_PLUGIN_ROOT}/scripts/<name>.mjs"`; it works from any directory.

Claude Code runs nothing when a plugin is uninstalled, and bragstash keeps the user's data outside the plugin folder (in `~/.bragstash` unless `BRAGSTASH_HOME` says otherwise). So `claude plugin uninstall` alone leaves the scheduled job and the stash behind. This skill removes them, then hands over to Claude Code.

**Step 1, find the data folder.** Run `node "${CLAUDE_PLUGIN_ROOT}/scripts/cursor.mjs" paths` and use the `data_root` it prints. Never use `printenv`, `echo` or `ls` to find the data folder, and never assume `<repo>/data`.

## 1. Ask what to do with the data

Tell the user plainly:
- The scheduled collection job, if any, is always removed.
- Their stash at `data_root` holds their evidence records, profile, rubric and generated documents. Nothing else backs it up.

Then ask one question with two choices:
- **Keep my data** (the default): remove only the scheduled job. They can reinstall later and carry on, or copy the folder elsewhere.
- **Delete my data**: also delete `data_root` permanently. Before accepting this, suggest copying the folder somewhere safe first, show the exact `data_root` path, and ask the user to confirm that path. Do not take a vague yes: the user must confirm this specific folder.

## 2. Run the script

- Keep: `node "${CLAUDE_PLUGIN_ROOT}/scripts/uninstall.mjs"`
- Delete, only after the user confirmed the exact path: `node "${CLAUDE_PLUGIN_ROOT}/scripts/uninstall.mjs" --delete-data --confirm "<data_root>"`

Never delete the data root, or anything in it, yourself (no `rm`, no file tools): the script refuses a path that does not match `data_root`, the home folder, a folder containing the plugin, or a folder without bragstash data.

It prints `{schedule_removed, data_root, data_deleted, records, refused?, note?}`. If `refused` is present, nothing was deleted: show the reason and stop; never work around it.

## 3. Hand over

Report what was removed and what was kept, with the `data_root` path if it was kept. Then tell the user to finish in Claude Code with `/plugin uninstall`, or from a shell:

```sh
claude plugin uninstall bragstash@bragstash
```

That removes the plugin itself. If the user installed it from a marketplace with another name, use `bragstash@<that marketplace>`.
