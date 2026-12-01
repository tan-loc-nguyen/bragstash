---
name: runs
description: "Show the collection run history per source, and acknowledge failed or missed runs."
---

# Runs

Run each script exactly as written here, as `node "${CLAUDE_PLUGIN_ROOT}/scripts/<name>.mjs"`; it works from any directory.

1. Run `node "${CLAUDE_PLUGIN_ROOT}/scripts/runs.mjs" list --last 10` (use a larger `--last` if the user asks).
2. Show one block per run, newest first: mode (`interactive` or `scheduled`), start and finish time, and for each source its `status`, `new`, `updated`, `redactions`, `quarantined` and `error`.
   - Pseudo-sources `claude`, `validate`, `guard` and `runner` are system steps. Say what a failure there means: `claude` is the headless session, `validate` means something outside the inbox changed, `guard` is a blocked write, `runner` is the scheduler itself.
   - A `missed` entry with action `notified` means a scheduled night was skipped on purpose (on_missed is notify). Offer `/bragstash:collect` to catch up, or `/bragstash:schedule` to switch to `catch-up`.
3. Run `node "${CLAUDE_PLUGIN_ROOT}/scripts/runs.mjs" unacked`. If it lists runs, show them and ask whether to acknowledge. Only after the user agrees, run `node "${CLAUDE_PLUGIN_ROOT}/scripts/runs.mjs" ack`.

Acknowledging only hides the notice. It does not fix the failure.
