---
name: log
description: "Record work the tools do not capture, such as incidents, mentoring, 1:1 feedback or talks, as a manual evidence record."
uses_fields: [id, source, scope, kind, role, title, url, date, updated_at, employer, summary, impact, dimensions, participants, collected_at, agent, connector]
---

# Log

Run each script exactly as written here, as `node "${CLAUDE_PLUGIN_ROOT}/scripts/<name>.mjs"`; it works from any directory. Records go through a batch and `node "${CLAUDE_PLUGIN_ROOT}/scripts/ingest.mjs"`. Never write to `data/evidence/`.

**Step 1, find the data folder.** Run `node "${CLAUDE_PLUGIN_ROOT}/scripts/cursor.mjs" paths` and use the paths it prints (`data_root`, `profile`, `rubric`, `inbox`, `drafts`, `output`, `sources`, `set_up`). Never use `printenv`, `echo` or `ls` to find the data folder, and never assume `<repo>/data`: a custom `BRAGSTASH_HOME` is only visible through this command. Wherever this skill says `data/`, it means the printed `data_root`. The command always exits 0, so it is safe before setup; `set_up: false` means run `/bragstash:setup`.

1. Ask what happened, in the user's words: what they did, and what it changed. Ask for the date (default today) and who was involved (kept locally, never in the summary).
2. Write an aggregate, not a transcript:
   - `title` up to 300 characters, `summary` up to 400 characters: what the user did.
   - `impact` up to 400 characters: why it mattered. Only numbers that measure what changed (cost, users, failures, latency). Never counts of lines, files, PRs, reviews, tests or documents, and never effort or throughput.
   - If a result belongs to a team, say so and state the user's part.
   - No secrets, no internal figures the user has not given, no pasted messages or documents.
3. Pick `dimensions` from `data/rubric.yml` ids that clearly apply (may be empty; rule tagging adds more). `kind` is `manual`, `role` is `author`, `url` is `""` unless there is a link.
4. Write `data/inbox/manual-manual-<timestamp>.json`:

```json
{
  "op": "records",
  "source": "manual",
  "scope": "manual",
  "connector": "manual",
  "agent": "claude-code",
  "complete": true,
  "window": { "from": "2025-09-30T00:00:00Z", "to": "2025-09-30T23:59:59Z" },
  "records": [
    {
      "id": "manual:2025-09-30-first-oncall-mentoring",
      "source": "manual", "scope": "manual", "kind": "manual", "role": "author",
      "title": "Mentored a new hire through their first on-call rotation",
      "url": "", "date": "2025-09-30", "updated_at": "2025-09-30T09:00:00Z",
      "employer": "<profile employer>",
      "summary": "Paired with a new hire before and during their first on-call week.",
      "impact": "They ran their first shift alone without escalating.",
      "participants": ["Mia Chen"],
      "dimensions": [],
      "collected_at": "<now, ISO>", "agent": "claude-code", "connector": "manual"
    }
  ]
}
```

   The id is `manual:<YYYY-MM-DD>-<slug>`, with a short kebab-case slug. Take `employer` from `data/profile.yml`.
5. Run `node "${CLAUDE_PLUGIN_ROOT}/scripts/ingest.mjs" <batch>`. Report `new`, and for any `rejected` entry show the errors and fix the record. If it is `quarantined`, say a secret was detected and the record was not stored.
