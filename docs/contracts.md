# bragstash contracts

Owned by Phase 0. Changes go through the orchestrator.

## Global Constraints

- Node `"engines": { "node": ">=24" }`, `"type": "module"`, files are `.mjs`.
- Runtime deps (installed in P0, nobody else adds any): `js-yaml`, `@secretlint/core`, `marked`, `playwright`. Dev: `vitest`.
  - **Amended after review:** `@secretlint/secretlint-rule-preset-recommend` is deprecated and is built into secretlint v14, so it is no longer a dependency. Get the preset with `import { getBuiltinRule } from "@secretlint/core/builtin"` and `getBuiltinRule("@secretlint/secretlint-rule-preset-recommend")`.
- **No network from scripts.** No imports of `node:http`, `node:https`, `node:net`, `node:tls`, `node:dgram`, `undici`, or global `fetch(`.
- **`node:child_process` is allowed only in:**
  - `scripts/lib/git-safety.mjs`
  - `scripts/run-scheduled.mjs`
  - `scripts/lib/schedulers/*.mjs`
  - `scripts/lib/notify.mjs`
  - `scripts/doctor.mjs`, which only spawns `node scripts/*.mjs` and `git`
  - `.githooks/pre-commit`, which spawns only `git` with fixed arguments
- **`playwright` is imported only in `scripts/pdf.mjs`.**
- Every user-data path comes from `scripts/lib/paths.mjs` `dataRoot()`, which honours `BRAGSTASH_HOME` and defaults to `~/.bragstash`.
  - **Amended for marketplace installs (0.2.0, owner sign-off):** the default was `<repo>/data`. An installed plugin runs from a versioned cache folder that Claude Code replaces on update, so data must live outside it. Scripts never use `process.cwd()` to find the repo.
- Skills and agents run scripts as `node "${CLAUDE_PLUGIN_ROOT}/scripts/<name>.mjs"` and name other plugin files through `${CLAUDE_PLUGIN_ROOT}`. Templates are read as files, where that variable is not filled in, so they name scripts without a runnable path (`select.mjs`).
- `data/evidence/**` is written only by `scripts/ingest.mjs`. Every JSON write uses `writeJsonAtomic`.
- **Raw fields rejected** at ingest: `body`, `content`, `text`, `diff`, `patch`, `transcript`, `html`, `markdown`.
- **Volume fields rejected** at ingest: `additions`, `deletions`, `files_changed`, `changed_files`, `lines`, `loc`, `comments_count`, `comment_count`, `commits_count`, `review_count`.
- **Length limits:** `summary` ≤ 400 chars, `impact` ≤ 400, `praise.quote` ≤ 300, `title` ≤ 300.
- **IDs and filenames:**
  - Record ID: `<source>:<native-id>`.
  - Manual ID: `manual:<YYYY-MM-DD>-<slug>`.
  - Evidence filename: the first 24 hex chars of `sha256(id)` + `.json`, under `evidence/<source>/`.
- Redaction token: `[REDACTED:<rule-id>]`.
- Cursor overlap: 3 days. Lock stale after 2 hours. `check-output` revise attempts: 3, enforced by the generate skill.
- Citation syntax in drafts: `[[ev:<record-id>]]`.
- **Banned phrases:** "passionate about", "leveraged", "spearheaded", "results-oriented", "proven track record", "best practices".
- All hooks, guards and runners are Node. No `.sh` or `.ps1` files are committed.
- The guard hook (`scripts/guard.mjs`) runs on every tool call in every session of an installed plugin. Its Write/Edit checks cover only paths inside the data root. Its Bash checks apply only when the hook input has no `cwd`, when `cwd` is inside the repo, inside the data root or a folder that contains it, or when the command names the data root (its absolute path, its `~`, `$HOME` and `${HOME}` forms, or its folder name when that is hidden, like `.bragstash`). Commands in the user's other projects pass untouched.
- Tests live under `test/<area>/*.test.mjs` and make no network calls. Every test that touches data sets `BRAGSTASH_HOME` to an `fs.mkdtemp` directory.
- Examples use the fictional company **"Northwind Labs"** and fictional people only.

## Contracts

**Batch file** (`data/inbox/<source>-<scope-slug>-<ts>.json`):
```json
{ "op": "records" | "updates",
  "source": "github", "scope": "acme/api", "connector": "mcp__github", "agent": "claude-code",
  "complete": true,
  "window": { "from": "2025-10-01T00:00:00Z", "to": "2025-11-30T00:00:00Z" },
  "records": [ /* op=records: full §7.1 records */ ],
  "updates": [ /* op=updates: { "id", "origin": "ai"|"manual", "dimensions_add": [], "impact"?: "" } */ ] }
```
`complete: false` means the connector reported truncated results, and the cursor must not advance.

**CLIs.** Every CLI prints exactly one JSON object to stdout. Exit codes: 0 ok, 1 failed check, 2 usage error, 3 not set up.

| Command | stdout |
|---|---|
| `node scripts/ingest.mjs <batch>` | `{batch, op, source, scope, new, updated, unchanged, rejected:[{index,id,errors}], redactions, quarantined:[id], cursor:{advanced, high_watermark, covered_to, covered_from, older?, gap?, future_window?}}`. A records batch whose `window.from` is before the entry's `covered_from` is an older window (`older:true`): it moves `covered_from` back to `window.from` only when complete, with no rejected record, and `window.to` at or after `covered_from` (else `gap:true`), and it never moves `covered_to` or `high_watermark`. The first contiguous window sets `covered_from` to its `window.from`. `covered_to` is capped at `min(window.to, now, rejected-cap)`; a `window.to` more than 5 min ahead of the clock does not advance and sets `future_window:true`. A first window (no coverage) is contiguous when its calendar day is not after `collect_from`. Manual and past-review batches never touch a cursor: `cursor:{advanced:false, applicable:false}`. |
| `node scripts/cursor.mjs since <source> <scope>` | `{source, scope, since, covered_to, covered_from, older}` (`since` always full ISO: the watermark minus the overlap, or `<collect_from>T00:00:00Z` if no cursor; `covered_to` and `covered_from` ISO or null; `older` is `{from: <collect_from>T00:00:00Z, to: covered_from}` when `collect_from` is earlier than `covered_from`, else null, and always null for an entry without `covered_from`) |
| `node scripts/cursor.mjs default-from` | `{collect_from}`: the local date six calendar months back (`YYYY-MM-DD`, clamped to the end of a shorter month). Setup offers it, and uses it when the user picks no date. |
| `node scripts/cursor.mjs now` | `{now}` (ISO). The only clock the collect skill uses for `window.to`, `collected_at` and batch names; `date` is denied in scheduled runs. |
| `node scripts/cursor.mjs paths` | `{data_root, set_up, profile, rubric, inbox, drafts, output, sources:[{source, scopes}]}`. All paths absolute, honouring `BRAGSTASH_HOME`. `set_up` is true only when `profile.yml` and `rubric.yml` both exist and validate. `sources` is from the profile, else `[]`. Always exits 0, never 3, so it is safe before setup. Every skill that touches data files runs it first and never uses `printenv`/`echo`/`ls` or `<repo>/data` to find the data folder. |
| `node scripts/index.mjs` | `{records, by_dimension:{}, by_kind:{}}` (also writes `state/index.json`) |
| `node scripts/tag.mjs` | `{retagged}` (re-applies rubric rules to all evidence, via the ingest code path) |
| `node scripts/validate.mjs` | `{ok, errors:[{path, problems}], secret_findings, tracked_data_files:[], warnings?:[string]}`. Outside a git checkout (no `.git`), `tracked_data_files` is `[]` and `warnings` is `["not a git checkout: git safety not checked"]`; that alone does not fail. |
| `node scripts/select.mjs --type <t> [--from] [--to] [--level] [--dimension] [--concerns <file>] [--limit 40]` | `{type, window, groups:[{key, label, clusters:[{cluster_id, ids, top, score}]}], praise:[id], past_review:[id]}` |
| `node scripts/check-output.mjs <draft.md> --type <t> [--save] [--force]` | `{pass, problems:[{rule, line, message}], saved?:{document, appendix?}}` |
| `node scripts/pdf.mjs <in.md> <out.pdf>` | `{pdf}` |
| `node scripts/runs.mjs begin --mode interactive\|scheduled` | `{run_id}`. Acquires `collect.lock`, or exits 1 with `{locked:true, held_by}`. |
| `node scripts/runs.mjs source <run_id\|current> <source> --status ok\|partial\|skipped\|failed [--new n --updated n --redactions n --quarantined n --error msg]` | `{ok:true}`. `current` means the most recent unfinished run. |
| `node scripts/runs.mjs end <run_id>` / `list [--last 10]` / `unacked` / `ack` | `{run}` (releases the lock) / `{runs}` / `{runs}` / `{acked}` |
| `node scripts/schedule.mjs on <daily\|weekdays\|weekly> [--at HH:MM] [--on-missed notify\|catch-up] \| off \| status` | `{installed, cadence, at, on_missed, next_run?, mechanism, logged_in_only:true}` |
| `node scripts/run-scheduled.mjs [--home <dir>]` | `{run_id, status, per_source}`. `--home` sets `BRAGSTASH_HOME` (the Task Scheduler job passes it this way). Also exports `cli(argv)`, which the launcher calls. |
| `node scripts/uninstall.mjs [--delete-data --confirm <data root>]` | `{schedule_removed, data_root, data_deleted, records, refused?, note?}`. Always runs `schedule off` first. Deletes the data root only with both flags, when `--confirm` resolves to exactly `dataRoot()`, the folder holds bragstash data, and it is not the filesystem root, a folder containing the home folder or one containing the plugin. A refusal deletes nothing and exits 1. The flags without each other exit 2. |
| `node scripts/record-root.mjs` (a `SessionStart` hook) | Not JSON, prints nothing. Writes `state/plugin-root.json` when `state/` exists and the recorded root differs. Always exits 0. |
| `<data root>/state/launcher.mjs` (copied from `scripts/launcher.mjs` by `schedule on`) | What the scheduled job runs. Node built-ins only. Reads `state/plugin-root.json`; if that folder is gone, uses the newest sibling version folder without `.orphaned_at`. Imports that folder's `scripts/run-scheduled.mjs` and calls `cli(argv)`. With no plugin found it exits 1 with a message on stderr. |

**Scheduler data root and launcher.** `schedule on` always writes `dataRoot()` into the job: launchd `EnvironmentVariables`, systemd `Environment=`, the cron line, and the Task Scheduler action (`--home`). The job runs `<data root>/state/launcher.mjs` with that folder as its working directory, never a path inside the plugin folder. `schedule off` removes the launcher. `buildClaudeArgs` passes `--add-dir <dataRoot>` when the data root is outside the repo, and allows the three scripts in exactly the skills' form, `Bash(node "<plugin root>/scripts/<name>.mjs" *)`. `schedule status` reports `job_data_root` (the installed job's data root; `null` = a job from before 0.2.0 that carries none; absent where unknown, Task Scheduler), and `doctor`'s `schedule` check warns when it is `null` or differs from the current `dataRoot()`.
| `node scripts/doctor.mjs [--reconcile]` | `{checks:[{id, status:"ok"\|"warn"\|"fail", message}]}`. Check ids in order: `git-tracked-data`, `hooks-path`, `data-root-git` (fails when the data root is inside a git work tree that does not ignore it), `legacy-data` (warns about a `profile.yml` left in `<repo>/data`), `user-allow-rules`, `schema`, `example-config`, `rubric-rules`, `schedule`, `recent-runs`, `quarantine`. Without a git checkout, the first two are `ok` when the data root is outside the plugin folder, else `warn`. |
| `node scripts/init-data.mjs` | `{created:[paths], hooks_path}` |
| `node scripts/session-notice.mjs` (the plugin's `SessionStart` hook, `hooks/hooks.json`) | Not JSON: one line of text on stdout when `runs.unacked()` is non-empty (failed source names, missed runs, quarantine count; never log error text), else nothing. Always exits 0, never throws, no `child_process`. |

**Collect with no sources.** `paths.set_up` false is the not-set-up path (`runner --status failed --error "not set up"` when scheduled). `set_up` true with `sources: []` is not a failure: nothing is reported as failed, the run ends cleanly, and interactive mode suggests `/bragstash:setup`.

**Who owns a run:**
- Interactive collect calls `begin` and `end` itself.
- `run-scheduled.mjs` calls `begin` and `end` around the headless session. The collect skill, in `--scheduled` mode, never calls `begin`/`end` and reports with `source current …`.

**State files** (under `dataRoot()/state/`):
- **`cursors.json`:** `{ "<source>|<scope>": { "high_watermark": ISO, "covered_to": ISO|null, "covered_from": ISO, "backfill": { "next_window_to": ISO|null } } }`. `covered_from` (added in 0.3.0) is where the contiguous covered range starts; entries written before it existed lack it.
- **`runs.log`** (JSONL): an append-only event log, one event per line, so parallel `runs source` calls cannot lose updates. Events:
  - `{event:"begin", run:{run_id, mode, started, finished:null, per_source:{}, acknowledged:false}}`
  - `{event:"skipped", run:{...as begin, plus skipped:"locked", finished set, acknowledged:true}}`
  - `{event:"source", run_id, name, fields:{status,new,updated,redactions,quarantined,error}}` (merged into `per_source[name]`)
  - `{event:"missed", run_id, missed:{scheduled_for, action:"notified"|"caught-up"}}`
  - `{event:"end", run_id, finished}`
  - `{event:"discard", run_id}`
  - `{event:"ack", run_ids:[...]}`
  - Folded on read into run objects `{run_id, mode, started, finished, missed?, skipped?, per_source:{<source>:{status,new,updated,redactions,quarantined,error}}, acknowledged}`. Those objects come only from `runs.mjs list|unacked` or `scripts/lib/runs-log.mjs`; nothing else may parse the file directly. A `notified` miss is an unacknowledged failure until `ack`.
- **`schedule.json`:** `{cadence, at:"02:00", on_missed:"notify"|"catch-up", last_slot_handled: ISO|null}`. The default `on_missed` is `notify`.
- **`headless.json`** (written by setup): `{claude_path, node_path, allowed_tools:[...], disallowed_tools:[...], mapped_servers:[{source, server}], cadence}`. `server` is the MCP server name as it appears in the init event's `mcp_servers[].name`; the runner records a failed connection under `source`. `per_source` keys are always profile source names, plus the reserved pseudo-sources `claude`, `validate`, `guard` and `runner`.
- **`plugin-root.json`:** `{root}`, the plugin folder the last session ran. Written by `record-root.mjs` and `schedule on`, read by the launcher.
- **`launcher.mjs`:** the scheduled job's entry point, present only while a schedule is on.
- **`collect.lock`:** `{pid, started}`
- **`cursors.lock`:** `{pid, started}`. Held only while ingest loads, decides and saves one batch's `cursors.json` key; created with `wx`, retried for about 5 s, stale after 30 s.

**Skill and template frontmatter:**
- Every `SKILL.md` and template has `name` and `description`.
- Any of them that reads evidence fields lists them in `uses_fields: [...]`. The P0 lint test checks these against the schema.


## Library interfaces and schema rulings (Phase 0)

**Schema details** (the orchestrator's rulings, binding on `schema.mjs`):
- **Record, required fields:** `id`, `source`, `scope`, `kind`, `role`, `title`, `url`, `date`, `updated_at`, `employer`, `summary`, `dimensions`, `collected_at`, `agent`, `connector`.
  - `url` may be `""` only for `kind` `manual` or `past-review`.
  - `date` is `YYYY-MM-DD`; `updated_at` and `collected_at` are ISO 8601 with an offset or `Z`.
  - `agent` is `"claude-code"` in v1.
- **Record, optional fields:** `impact`, `related_keys`, `participants`, `dimension_origin`, `praise` (required when `kind` is `praise`), `content_hash`, `redactions`, `locked`. Arrays default to `[]`, `redactions` to `0`, `impact` to `""`.
- **Profile:**
  - required: `name`, `role`, `level`, `employer`, `collect_from` (`YYYY-MM-DD`), `sources: [{source, scopes: string[], connector}]`
  - optional: `target_level`, `confidential_terms: string[]`, `confidential_domains: string[]`
- **Rubric:**
  - required: `company`, `levels: string[]` (non-empty), `dimensions: [{id, name, criteria: {<level>: string}}]`
  - `id` is unique and kebab-case
  - optional `rule: {kinds?: KIND[], roles?: ROLE[], keywords?: string[]}`
- **Template meta:**
  - required: `name`, `description`, `purpose`, `audience`, `audience_scope` (`internal`\|`external`), `group_by` (`time`\|`dimension`\|`concern`\|`story`\|`project`), `level` (`current`\|`target`\|`none`), `window`, `length`, `required_inputs: string[]`, `sections: string[]`, `framing: string[]`, `uses_fields: string[]`
  - optional: `variants: string[]`

**Interfaces produced** (everyone consumes these):
- `paths.mjs`: `repoRoot(): string`, `dataRoot(): string`, `dataPath(...parts: string[]): string`
- `fsx.mjs`:
  - `writeJsonAtomic(file, value, {retries=5, delayMs=50}?): Promise<void>` writes a same-directory temp file, then renames it, retrying on `EPERM`/`EBUSY`/`EACCES`.
  - `readJson(file, fallback?): Promise<any>` strips a BOM.
  - `listJson(dir): Promise<string[]>`
  - `appendJsonl(file, obj): Promise<void>`
  - `moveFile(from, to): Promise<void>`
- `schema.mjs`:
  - constants `KINDS`, `ROLES`, `RAW_FIELDS`, `VOLUME_FIELDS`, `LIMITS`, `EVIDENCE_FIELDS: Set<string>`
  - `validateRecord(r): {ok, errors: string[]}`
  - `validateBatch(b): {ok, errors}`
  - `validateRubric(r): {ok, errors}`
  - `validateProfile(p): {ok, errors}`
  - `validateTemplateMeta(m): {ok, errors}`
- `ids.mjs`: `makeId(source, nativeId)`, `manualId(date, slug)`, `fileNameForId(id)`, `evidenceFile(record): string` (a relative path `evidence/<source>/<file>`)
- `config.mjs`:
  - `loadProfile(): Promise<Profile>` and `loadRubric(): Promise<Rubric>` both throw `NotSetUpError` when the file is missing.
  - `loadTemplate(name): Promise<{meta, body}>` searches `data/templates/` first, then `templates/`.
- `evidence-read.mjs`: `readRecord(id): Promise<Record|null>`, `listRecords({source?}?): Promise<Record[]>`
- `cli.mjs`: `runCli(mainFn)` prints the returned object as JSON. It maps `NotSetUpError` to exit 3 plus the setup hint, usage errors to exit 2, and unexpected errors to exit 1 with a message rather than a stack trace.
- `secrets.mjs` **(stub, replaced in P2)**: `scanText(text): Promise<{redacted: string, findings: {rule, start, end}[], unredactable: boolean}>`. The stub returns the text unchanged with no findings.
- `git-safety.mjs`: `trackedDataFiles(): Promise<string[]>` (runs `git ls-files -- data/`, excluding `data/.gitkeep`), `installGitHooks(): Promise<string>` (sets `core.hooksPath .githooks`), `currentHooksPath(): Promise<string>`. All three take `{root = repoRoot()}` and throw `not a git checkout` unless `root` is the top of its own checkout, so they never act on a repository that merely contains the plugin cache.

## Additional exports and rules (Phase 0)

- `scripts/lib/cli.mjs`
  - `UsageError`: throw it from a CLI's main function to get exit 2 with `{"error": message}`.
  - `runCli` does **not** infer exit 1 from a returned `{ok:false}` or `{pass:false}`. A CLI whose check fails must set `process.exitCode = 1` itself. Thrown errors other than `NotSetUpError` and `UsageError` exit 1 with a message, no stack trace.
- `scripts/lib/config.mjs`
  - `SETUP_HINT`: the string `bragstash is not set up — run /bragstash:setup`, used by `NotSetUpError`.
  - `parseFrontmatter(text)`: splits `---` YAML frontmatter from a Markdown body (tolerates BOM and CRLF) and returns `{meta, body}`. Used by `loadTemplate` and the lint tests.
- `scripts/lib/schema.mjs`
  - `withDefaults(record)`: returns the record with `impact: ""`, `related_keys`, `participants`, `locked` as `[]`, `redactions: 0` and `dimension_origin: {rule:[], ai:[], manual:[]}` filled in where absent.
  - `validateUpdate(u)`: validates one `updates[]` entry (`id`, `origin` `"ai"|"manual"`, `dimensions_add`, optional `impact` of at most 400 chars). `validateBatch` calls it for every entry; for `op: "records"` it checks the envelope only, and ingest validates each record separately.
- Manual records must use `source: "manual"`, because a record id must start with `<source>:` (`manual:<YYYY-MM-DD>-<slug>`).
- `validateRecord` does not check `dimensions` against the rubric. That is ingest's job.
