---
name: schedule
description: "Turn unattended collection on or off, or show its status. Asks for the run time and what to do about missed runs."
argument-hint: "on [daily|weekdays|weekly] | off | status"
---

# Schedule

Run each script exactly as written here, as `node "${CLAUDE_PLUGIN_ROOT}/scripts/<name>.mjs"`; it works from any directory. Collection runs headless and read-only, only while the user is logged in.

**Status.** `node "${CLAUDE_PLUGIN_ROOT}/scripts/schedule.mjs" status`. Show whether it is installed, the cadence, the time, `on_missed`, the next run and the mechanism. Always say it runs only while the user is logged in (`logged_in_only`).

**Off.** `node "${CLAUDE_PLUGIN_ROOT}/scripts/schedule.mjs" off`, then show the status.

**On.** Needs `data/state/headless.json`, which `/bragstash:setup` writes. If `schedule.mjs` exits 3, run `/bragstash:setup` first.
1. Ask the cadence: `daily`, `weekdays` or `weekly`.
2. Ask the run time. Default `02:00` local, so it stays out of working hours. Accept `HH:MM`.
3. Ask what should happen when a run is missed because the machine was asleep or off. Explain both options:
   - `notify` (default): do not collect. Send a notification and show the miss in `/bragstash:help` until acknowledged. Nothing runs during working hours, and no data is lost because the next run starts from each source's cursor.
   - `catch-up`: collect automatically when the machine wakes, at low priority. Nothing is missed, but it can run while the user is working.
4. Run `node "${CLAUDE_PLUGIN_ROOT}/scripts/schedule.mjs" on <cadence> --at <HH:MM> --on-missed <notify|catch-up>`. Never write `schedule.json` by hand.
5. Show the resulting status, and remind the user each run has a fixed overhead for loading their connectors (see `/bragstash:setup`).
