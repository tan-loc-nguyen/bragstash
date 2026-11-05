---
name: setup
description: "First-time setup, re-runnable: data folder, profile, connectors, rubric, optional schedule, and the first collection."
---

# Setup

Run commands from the bragstash repo root. Every step can be re-run; show what already exists and ask before changing it. Never overwrite a file the user edited without asking.

**Step 1, find the data folder.** Run `node scripts/cursor.mjs paths` and use the paths it prints (`data_root`, `profile`, `rubric`, `inbox`, `drafts`, `output`, `sources`, `set_up`). Never use `printenv`, `echo` or `ls` to find the data folder, and never assume `<repo>/data`: a custom `BRAGSTASH_HOME` is only visible through this command. Wherever this skill says `data/`, it means the printed `data_root`. The command always exits 0, so it is safe before setup; `set_up: false` means run `/bragstash:setup`.

## 1. Environment

Check that `node_modules/` exists (otherwise tell the user to run `npm install`) and that `node --version` is 24 or newer.

## 2. Data folder and hooks

Run `node scripts/init-data.mjs`. It creates the `data/` layout only and never copies example files, so a fresh clone stays "not set up" until steps 3 and 5 write `data/profile.yml` and `data/rubric.yml`. It then sets `core.hooksPath` so the pre-commit hook is active. A `hooks_path` of `null` means this is not a git checkout; say git cannot protect `data/` then, and that the data root should stay outside any repository.

`examples/` holds fictional Northwind Labs files for reference only. `/bragstash:doctor` fails if your profile is still the example.

## 3. Profile

Ask, then write `data/profile.yml` from the answers (never from `examples/profile.yml`):
- `name`, `role`, `level`, optionally `target_level`, `employer` (a short company id), `collect_from` (`YYYY-MM-DD`, how far back evidence starts).
- `confidential_terms`: project codenames, repo and channel names that must never appear in an external document. `confidential_domains`: internal domains. Seed both from the sources chosen in step 4.
- `sources` is written in step 4.

## 4. Connectors

1. Ask which tools the user works in: GitHub, Jira, Confluence, Slack, Figma, others.
2. Detect which have a connector in this session: look at the MCP servers and tools you can see. Report each tool as found, missing, needing auth, or blocked, and for each problem offer exactly two choices:
   - missing: **add now** (show how to add the connector to this agent, wait, then re-detect) or **skip**.
   - needs authentication: **re-authenticate** (point to the agent's connector settings, then re-check) or **skip**.
   - blocked (a permission or policy denies it): **retry** or **skip**.
   Skipping a source never stalls setup: leave it out of `sources` and `mapped_servers`, and continue. Do not invent a server.
3. For each found tool, ask for its scopes: repos, Jira projects, Confluence spaces, Slack channels, Figma files. Each source maps to an adapter in `skills/collect/`.
4. Write `sources` in `data/profile.yml`: `{source, scopes: [...], connector: <server name>}`. A source may also carry a `mapping` key: the field mapping the generic adapter (`skills/collect/sources/generic.md`) saved after the user confirmed it. When re-running this step and rewriting `sources`, keep every existing `mapping` unchanged. When adding a connector that is not a built-in source, offer to set up the generic adapter, which creates its `mapping` on the first collection; never invent a mapping here.
5. Write the read-only headless configuration `data/state/headless.json`:

```json
{
  "claude_path": "<absolute path from: command -v claude>",
  "node_path": "<absolute path from: node -p process.execPath>",
  "allowed_tools": ["mcp__github__get_pull_request", "mcp__github__list_pull_requests"],
  "disallowed_tools": ["mcp__<every-other-server>"],
  "mapped_servers": [{ "source": "github", "server": "github" }],
  "cadence": "daily"
}
```

   - `mapped_servers`: one `{source, server}` per profile source. `source` is the profile source name; `server` is the MCP server name exactly as this agent reports it (the same name the scheduled run's init event lists).
   - `allowed_tools`: only the read tools of the confirmed servers, classified by name: a name containing `get`, `list`, `search`, `read`, `fetch` or `query` is a read tool. A name containing a write verb (`create`, `update`, `delete`, `remove`, `post`, `send`, `set`, `write`, `edit`, `add`, `transition`, `comment`, `upload`, `move`, `merge`, `archive`) is excluded even if it also contains a read word (for example `get_or_create_page`). Anything else is never allowed. Show the full list and let the user remove entries.
   - `disallowed_tools`: `mcp__<server>` for every connected server that is not mapped to a source.
   - Write the file only after the user confirms the lists.

## 5. Rubric

Ask whether the user wants to paste or point to their company's leveling document, or start from the example rubric. Use `examples/rubric.yml` only when the user explicitly chooses to start from it; then replace `company` with theirs, and have the user confirm or edit every dimension before writing.
- From a document: draft `data/rubric.yml` with `company`, `levels` (all of them), and every `dimensions` entry as `{id (kebab-case, unique), name, criteria: {<level>: text}}`. Keep the company's own wording and its own dimension count.
- Propose a `rule` for each dimension when a rule is clear: `kinds` (from `pr-authored, pr-reviewed, issue, doc, doc-comment, thread, praise, design, meeting, manual, past-review`), `roles` (`author, reviewer, contributor, mentioned, recipient`), `keywords`. Give each dimension a specific rule or omit `rule` entirely. Never write an empty `rule: {}` and never leave an empty `kinds`, `roles` and `keywords` set: an empty rule matches every record. A dimension with no rule is tagged only by `/bragstash:tag ai` or by hand.
- Show the draft and get the user's agreement before writing. Then run `node scripts/tag.mjs` if evidence already exists.

## 6. Schedule (optional)

Offer to turn the schedule on. Before the user picks a cadence, show this per-run overhead note: every scheduled run loads the user's MCP tools and hooks, which costs a fixed overhead of roughly $0.17 to $0.26 per trivial run when about 500 tools are loaded, and less with fewer. Denying unmapped servers (the `disallowed_tools` above) cut one measured setup from 533 tools to 109. So a daily run is a recurring cost; weekdays or weekly costs less.

If they want it, ask both questions: the cadence and run time (default `02:00` local), and what to do about a missed run (`notify`, the default, or `catch-up` at wake at low priority; explain both as `/bragstash:schedule` does). Then run `node scripts/schedule.mjs on <cadence> --at <HH:MM> --on-missed <notify|catch-up>`, or hand over to `/bragstash:schedule`. Never write `schedule.json` by hand. Update `cadence` in `headless.json` to match.

## 7. PDF export (optional)

Exporting a document to PDF (`/bragstash:generate`, `node scripts/pdf.mjs`) needs a browser once. Offer to run `npx playwright install chromium` now, or tell the user to run it the first time a PDF export says the browser is missing. Skip it if they only want Markdown.

## 8. First collection

Warn first: the first collection backfills from `collect_from`, which can take a while and use a lot of the user's Claude quota for a long window. Offer to start with a shorter window (a later `collect_from`) and widen it later. If the user agrees, run `/bragstash:collect`. Finish by running `/bragstash:doctor`.
