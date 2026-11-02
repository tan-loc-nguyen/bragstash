# bragstash

bragstash collects evidence of your work through the connectors in your coding agent (GitHub, Slack, Jira, Confluence, Linear, Notion, Google Drive, Figma and others). It keeps an aggregated summary of each item, with a link, in a local `data/` folder. It then generates career documents from that stash. Every claim in a document cites a stored record.

It is for anyone whose tools have a connector: developers, product managers, designers, engineering managers.

## What it produces

- **digest**: a summary for 1:1s and retros
- **self-review**
- **promotion case**
- **PIP response**
- **interview stories** and **resume bullets**
- **design case study**

You can also add your own output types in `data/templates/`.

## Requirements

- Node 24 or later
- [Claude Code](https://claude.com/claude-code)
- The connectors for the tools you want to collect from
- Optional, for PDF export: `npx playwright install chromium`

## Quick start

```sh
git clone <this repo>
cd bragstash
npm install
npm run claude
```

Then, inside Claude Code:

```
/bragstash:setup      # profile, connectors, rubric, optional schedule
/bragstash:collect    # pull your recent work into the stash
/bragstash:generate promotion-case
```

## Commands

| Command | What it does |
|---|---|
| `/bragstash:help` | Show the menu and any failed or missed runs not yet acknowledged |
| `/bragstash:setup` | First-time setup (re-runnable): data folder, profile, connectors, rubric, optional schedule, first collection |
| `/bragstash:collect` | Collect recent work through your connectors and ingest it as aggregated records |
| `/bragstash:tag` | Re-run rule tagging, add AI-suggested dimensions (`tag ai`), or tag a record by hand |
| `/bragstash:log` | Record work the tools miss: incidents, mentoring, 1:1 feedback, talks |
| `/bragstash:import-review` | Bring a past performance review from `data/inputs/` into the stash |
| `/bragstash:story` | Build a STAR+R story from stored evidence |
| `/bragstash:assess` | Show evidence coverage per rubric dimension for a level, with gaps and suggested actions |
| `/bragstash:generate` | Generate a career document and check it before saving |
| `/bragstash:schedule` | Turn unattended collection on or off, or show its status |
| `/bragstash:runs` | Show collection run history per source and acknowledge failed or missed runs |
| `/bragstash:doctor` | Check git safety, schema, schedule, recent runs and whether each connector answers |

## Privacy

- **Your data stays in `data/` and is never committed.** Four layers enforce this: `.gitignore`, a pre-commit hook, a guard hook that blocks staging `data/`, and `doctor`, which checks the setup.
- **Only aggregated summaries and links are saved.** Never raw content, code, diffs, document bodies or message transcripts.
- **Secrets are redacted or quarantined** before anything is written.
- **External outputs are scrubbed.** Resume bullets, interview stories and design case studies must not contain your confidential terms, internal domains or evidence links. Evidence IDs and links go in a separate private appendix.
- **The scripts make no network calls.** Collection happens through your agent's connectors.
- **What reaches the AI provider** is covered by your own account and your company's policy. Check it before you connect work tools.

## Impact, not volume

bragstash records what changed, not how much you typed. Before any number is written, it asks: does this number measure you, or does it measure what changed? Counts of lines, files, PRs, reviews, tests or documents are cut. Cost, users affected, failures eliminated and latency are kept.

- Bad: "Authored 300 PRs and reviewed 600."
- Good: "Cut checkout timeouts from 600/day to 40/day (team result; my part: I designed the retry and fallback path)."

The generation check rejects volume metrics.

## Scheduling

`/bragstash:schedule on daily|weekdays|weekly` runs collection unattended.

- **Time:** 02:00 local by default, so it stays out of your working hours. Change it with `--at HH:MM`.
- **Read-only:** headless runs use `--permission-mode dontAsk`. They read through connectors and write only to `data/inbox/`. The ingest script then saves evidence and state.
- **Missed runs:** `--on-missed notify|catch-up`. `notify` (the default) sends a notification and collects nothing. `catch-up` collects when the machine wakes, at low priority. No data is lost either way, because the next run starts from each source's cursor.
- **Overhead:** every run pays a fixed cost to load your connectors and hooks. Measured on a trivial run, it was about $0.17 to $0.26 with a large number of MCP tools loaded, and less with fewer. Setup shows it when you pick a cadence.
- **Logged in only:** runs happen only while you are logged in.

Verification status:

| OS | Mechanism | Status |
|---|---|---|
| macOS | launchd LaunchAgent | Headless collection verified under launchd; the installer not yet verified end to end |
| Linux | systemd user timer, cron fallback | Implemented and unit-tested, not verified on a real machine |
| Windows | Task Scheduler | Implemented and unit-tested, not verified on a real machine |

## Known limitations

- The connector query syntax in the source guides has not been verified against live connectors. Expect to adjust it.
- Entropy-based secret detection has documented gaps. Do not treat it as a guarantee.
- The Bash guard is defense in depth. Variable or command indirection is out of scope.
- Deletions at the source are not detected. The stash keeps a record after the original is removed.

## Roadmap

1. Codex CLI support
2. Antigravity CLI support
3. Plugin publishing: install from a marketplace, with your data kept in a workspace folder you choose (`BRAGSTASH_HOME`)

## Development and license

```sh
npm test
```

MIT. See `LICENSE`.
