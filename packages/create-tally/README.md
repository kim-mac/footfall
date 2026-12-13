# create-tally

Sets up [Tally](https://github.com/kim-mac/tally) analytics on your Cloudflare account in one command:

```bash
npx create-tally
```

It creates a D1 database, runs migrations, deploys the Worker, saves your dashboard password and adds your first site, then prints the snippet to paste.

Flags: `--dir`, `--name`, `--domain`, `--site`, `--password`, `--yes`, `--dry-run`.
