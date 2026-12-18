# create-footfall

Sets up [Footfall](https://github.com/kim-mac/footfall) analytics on your Cloudflare account in one command:

```bash
npx create-footfall
```

It creates a D1 database, runs migrations, deploys the Worker, saves your dashboard password and adds your first site, then prints the snippet to paste.

Flags: `--dir`, `--name`, `--domain`, `--site`, `--password`, `--yes`, `--dry-run`.
