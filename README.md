# bragstash

bragstash collects evidence of your work (pull requests, tickets, documents, messages) through the connectors in your coding agent, keeps an aggregated summary of each item in a local `data/` folder, and generates career documents from it: promotion cases, self-reviews, PIP responses, resume bullets and more. Every claim links back to a real record.

Your data stays on your machine and out of git.

## Get started

Requires Node 24 or later and [Claude Code](https://claude.com/claude-code).

```sh
npm install
npm run claude
```

Then, inside Claude Code:

```
/bragstash:setup
```

## License

MIT
