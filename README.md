<div align="center">

# bragstash

### A brag document that writes itself, from the tools you already work in 📦

[![test](https://github.com/tan-loc-nguyen/bragstash/actions/workflows/test.yml/badge.svg)](https://github.com/tan-loc-nguyen/bragstash/actions/workflows/test.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-859900)](LICENSE)
![Node 24+](https://img.shields.io/badge/Node-24+-5FA04E?logo=nodedotjs&logoColor=white)
![Claude Code plugin](https://img.shields.io/badge/Claude_Code-plugin-D97757?logo=claude&logoColor=white)

[Quick start](#-quick-start) · [What it writes](#-what-it-writes) · [How it works](#-how-it-works) · [Privacy](#-privacy) · [Scheduling](#-unattended-collection) · [Commands](#%EF%B8%8F-commands)

</div>

<br>

Review season comes round and the question is always the same: *what did I actually do since March?* The answer is scattered across pull requests, tickets, threads and docs, and most of it is already forgotten.

bragstash is a [Claude Code](https://claude.com/claude-code) plugin that collects that work for you, through the connectors your agent already has. It keeps a short summary and a link for each item in a local folder that git never commits. When you need a self-review, a promotion case or a set of resume bullets, it writes the document from that stash, and every claim cites the record it came from.

It works for anyone whose tools have a connector: engineers, engineering managers, product managers and designers.

```text
- Ran the migration of legacy accounts to the new sign-in service with a rollback
  path per batch; about 80K users migrated with no forced password resets. This was
  a multi-team result and I wrote and ran the batch step. [[ev:jira:PLAT-310]]
```

<sub>A line from the fictional example in `examples/outputs/`. Each `[[ev:…]]` points to a stored record, and the check refuses a document whose citations don't resolve.</sub>

## ✨ Features

|  |  |
|---|---|
| 🔌 **Connectors, not API keys** | Collects through your agent's own connectors: GitHub, Jira and Confluence, Linear, Notion, Slack, Google Drive and Figma, plus a generic guide for anything else. If your company blocks a tool for agents, bragstash can't reach it either. |
| 🧾 **Summaries, not copies** | Stores what happened and why it mattered, with a link. Never code, diffs, document bodies or message transcripts. |
| 🔗 **Every claim cited** | Documents cite records, and a check runs before anything is saved. |
| 📏 **Impact, not volume** | Line counts, PR counts and other measures of effort are rejected. What changed is kept. |
| 🏢 **Your company's rubric** | Evidence is mapped to the levels and dimensions of *your* company's career ladder, not a generic one. |
| 🌙 **Collects while you sleep** | Optional nightly collection on macOS, Linux or Windows, read-only and at low priority. |
| 🔐 **Secrets stay out** | Collected text is scanned before saving. Secrets are redacted, and anything that can't be cleaned is quarantined. |
| 🩺 **Tells you what broke** | Failed or missed runs show up the next time you open Claude Code, and `doctor` checks the whole setup. |

## 🚀 Quick start

You need Node 24 or later, git, Claude Code, and the connectors for the tools you want to collect from.

```sh
git clone https://github.com/tan-loc-nguyen/bragstash.git
cd bragstash
npm install
npm run claude          # starts Claude Code with the plugin loaded
```

Then, in Claude Code:

```text
/bragstash:setup                    # profile, connectors, rubric, optional schedule
/bragstash:collect                  # pull your recent work into the stash
/bragstash:generate promotion-case  # write a document from it
```

Setup asks about your role and level, checks which connectors answer, and drafts a rubric with you from your company's ladder. You can run it again at any time. A connector that is missing, expired or blocked is reported, and you can skip that source.

<details>
<summary><b>Optional: PDF export</b></summary>

<br>

Documents are saved as Markdown. To export a PDF as well, install the browser once:

```sh
npx playwright install chromium
```

</details>

## 📝 What it writes

| Output | For | Shape |
|---|---|---|
| **Digest** | You and your manager | A dated summary for 1:1s and retros, by week or month |
| **Self-review** | Manager and review committee | Organized by rubric dimension |
| **Promotion case** | Promotion committee | Evidence against the target level, gaps included |
| **PIP response** | Manager and HR | A factual answer to each concern, built from your records |
| **Interview stories** | Interviewers elsewhere | STAR+R stories, scrubbed for external use |
| **Resume bullets** | Recruiters | Short and impact-first, scrubbed for external use |
| **Design case study** | Portfolio readers | One project end to end, scrubbed for external use |

Documents for an outside reader are checked for your confidential terms, internal domains and evidence links, and the citations go into a separate private appendix. To add your own output types, put a template in `data/templates/`.

## 🧩 How it works

```mermaid
flowchart LR
    tools([Your tools]) -->|connectors| agent[Claude Code]
    agent -->|proposes a batch| inbox[data/inbox]
    inbox --> ingest[ingest script<br/>validate · redact · tag]
    ingest --> stash[(data/<br/>evidence + cursors)]
    stash -->|select| agent
    agent -->|draft| check[check-output<br/>citations · volume · scrub]
    check --> out[data/output]
```

**The agent proposes, the code disposes.** The agent only ever writes a batch to `data/inbox/`. A plain Node script validates it, redacts secrets, tags each record against your rubric and saves it. Each source keeps a cursor, so the next collection starts where the last one stopped and a skipped window is never jumped over. Generation works the same way: the agent drafts, and `check-output` decides whether the draft is saved.

## 🔒 Privacy

Everything bragstash keeps lives in `data/`. Four layers stop it from being committed:

1. `.gitignore` covers the folder.
2. A pre-commit hook refuses anything staged from it.
3. A guard hook stops the agent from staging it or writing evidence directly.
4. `doctor` checks that the other three are in place.

The scripts make no network calls; collection happens only through your agent's connectors. What your agent sends to its AI provider is covered by your own account and your company's policy, so check that before you connect work tools.

> [!IMPORTANT]
> Because git ignores `data/`, **nothing backs it up for you.** Copy it somewhere safe from time to time. To keep it elsewhere, set `BRAGSTASH_HOME` to another folder.

## 📏 Impact, not volume

Before any number is written, bragstash asks: *does this number measure you, or does it measure what changed?*

| ❌ Measures you: cut | ✅ Measures what changed: keep |
|---|---|
| "Authored 212 PRs and reviewed 409" | "Third-party spend fell from $90/day to $0" |
| "Shipped it in a single 4,210-line PR" | "About 80K users migrated with no forced password resets" |
| "Wrote 7 design docs" | "Checkout timeouts fell from 600/day to 40/day" |

A reader cares that the spend went to zero, not how many lines it took. The check rejects volume metrics in every document.

## 🌙 Unattended collection

```text
/bragstash:schedule on daily     # or weekdays, weekly
```

- **At night:** runs at 02:00 local time by default, so it stays out of your way. Change it with `--at HH:MM`.
- **Read-only:** a headless run reads through connectors and writes only to `data/inbox/`. The ingest script does the rest.
- **Missed runs:** if the machine was asleep, `--on-missed notify` (the default) tells you and collects nothing. `--on-missed catch-up` collects when it wakes, at low priority. Either way nothing is lost, because the next run starts from each source's cursor.
- **Only while you're logged in.**

| OS | Runs with | Status |
|---|---|---|
| macOS | launchd | Headless collection verified; the installer not yet verified end to end |
| Linux | systemd user timer, cron fallback | Unit-tested, not yet run on a real machine |
| Windows | Task Scheduler | Unit-tested, not yet run on a real machine |

## ⌨️ Commands

<details>
<summary><b>All twelve commands</b></summary>

<br>

| Command | What it does |
|---|---|
| `/bragstash:help` | The menu, plus any failed or missed runs not yet acknowledged |
| `/bragstash:setup` | Data folder, profile, connectors, rubric, optional schedule, first collection |
| `/bragstash:collect` | Collect recent work and ingest it |
| `/bragstash:log` | Record what the tools miss: incidents, mentoring, feedback, talks |
| `/bragstash:import-review` | Bring a past performance review from `data/inputs/` into the stash |
| `/bragstash:tag` | Re-run rule tagging, add AI-suggested dimensions (`tag ai`) or tag a record by hand |
| `/bragstash:story` | Build a STAR+R story from stored evidence |
| `/bragstash:assess` | Evidence coverage per rubric dimension for a level, with gaps |
| `/bragstash:generate` | Write a document and check it before saving |
| `/bragstash:schedule` | Turn unattended collection on or off, or show its status |
| `/bragstash:runs` | Run history per source; acknowledge failed or missed runs |
| `/bragstash:doctor` | Check git safety, the schema, the schedule, recent runs and each connector |

</details>

## 💸 Cost

bragstash itself is free, and its scripts call no AI service. Collection and writing run on your Claude Code plan or API key.

- **A scheduled run** has a fixed start-up cost for loading your connectors and hooks: about $0.17 to $0.26 per run with many MCP tools installed, less with fewer. Setup shows it when you pick a cadence.
- **A generated digest** cost about $0.40 in testing.

## 🚧 Limitations

- The query syntax in the source guides hasn't been tested against live connectors yet. Expect to adjust it.
- Secret detection has known gaps, especially the entropy-based part. It reduces risk; it doesn't remove it.
- The guard hook is one layer of several, not a sandbox.
- Deletions at the source aren't detected. A record stays after its original is removed.

## 🗺️ Roadmap

1. Codex CLI support
2. Antigravity CLI support
3. Install from a plugin marketplace, with your data in a folder you choose

## 🛠️ Development

```sh
npm test
```

The suite runs on macOS, Linux and Windows in CI. The contracts between the agent and the scripts (batch format, CLI output, state files) are in [docs/contracts.md](docs/contracts.md), and the rules for agents working on this repository are in [AGENTS.md](AGENTS.md).

---

Made by [Tan Loc Nguyen](https://www.tanlocnguyen.com). [MIT License](LICENSE).
