# Footfall

**Cookieless, self-hosted web analytics on Cloudflare.** One Worker, one D1 database, a 2.6 KB script, and it runs on Cloudflare's free tier.

You get Plausible/Umami-level analytics plus things they don't have, like **AI crawler tracking**: see when ChatGPT, Claude or Perplexity fetch your pages.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/kim-mac/footfall/tree/main/worker)

## Features

| | |
|---|---|
| **Traffic** | Unique visitors, visits, pageviews, views per visit, bounce rate, visit duration, compared with the previous period |
| **Acquisition** | Sources (X, Google, ChatGPT, Perplexity, Claude, Gemini, Reddit, HN and 30+ more), referrers, UTM campaigns, medium, content, term |
| **Content** | Top, entry and exit pages, time on page, scroll depth |
| **Audience** | Countries, regions, cities, devices, browsers, OS, screen sizes, languages, new vs returning (opt-in), how soon people come back, visits per visitor |
| **Filters** | Click any row to filter the whole dashboard, e.g. "visitors from X on mobile who viewed /pdf/*" |
| **Tool usage** | Per page: visitors, how many actually used it, usage rate, times used, average and total time. Per tool (from the `tool` event property) |
| **Conversions** | Custom events with properties, goals with conversion rates, multi-step funnels with drop-off |
| **Journeys** | Most common paths, and where visitors came from and went next around any page |
| **Auto events** | Outbound link clicks, file downloads, 404s, JavaScript errors, with no code needed |
| **Performance** | Real-user Core Web Vitals (LCP, INP, CLS, FCP, TTFB) at p75, by page and device |
| **AI crawlers** | ChatGPT-User, OAI-SearchBot, GPTBot, ClaudeBot, PerplexityBot, Googlebot, Bingbot… and which pages they fetch |
| **Realtime** | Live visitors, pages, sources, countries and an activity feed |
| **Sharing** | Public read-only dashboard links, CSV export, REST API with keys |
| **Notifications** | Weekly email report, traffic-spike alerts by email or Discord/Slack webhook |
| **Privacy** | No cookies, no IPs stored, daily-rotating visitor hash, bots and headless browsers filtered |

## Install the server (pick one)

**One command** (recommended):

```bash
npx create-footfall
```

It asks for a folder, your first domain and a dashboard password, then creates the D1 database, runs migrations, deploys the Worker, saves the secrets and adds your site. It prints your dashboard URL and the snippet to paste.

**Deploy button:** click the button above. Cloudflare forks the repo, creates the database and asks for `DASHBOARD_PASSWORD`. Then sign in and add your site in Settings.

**Manual:**

```bash
cd worker && npm install
npx wrangler d1 create footfall        # paste the id into wrangler.toml
npm run deploy                      # builds, migrates, deploys
npx wrangler secret put DASHBOARD_PASSWORD
npx wrangler secret put SESSION_SECRET   # any long random string
```

## Add it to a website

**Script tag** (any site: HTML, WordPress, Webflow, Framer…):

```html
<script defer src="https://footfall.you.workers.dev/t.js" data-site="mysite"></script>
```

**npm** (React, Next.js, Vue, Svelte…):

```bash
npm i footfall-analytics
```

```tsx
// Next.js app/layout.tsx (or any React root)
import { Footfall } from 'footfall-analytics/react';
<Footfall host="https://footfall.you.workers.dev" site="mysite" />

// anywhere
import { track } from 'footfall-analytics';
track('convert_done', { tool: 'png-to-jpg' });
```

Typed events:

```ts
import { createTracker } from 'footfall-analytics';
export const footfall = createTracker<{ convert_done: { tool: string }; signup: undefined }>();
footfall.track('convert_done', { tool: 'png-to-jpg' }); // autocompleted + type-checked
```

**No-code events:** `<button data-footfall="signup_click" data-footfall-plan="pro">` sends `signup_click` with `{ plan: "pro" }`.

**Script options:** `data-returning="true"` (returning visitors, enable it for the site too), `data-auto="outbound,downloads"` or `"false"`, `data-hash="true"` (hash routers), `data-api="https://…"` (custom endpoint), `data-dev="true"` (track localhost). Mark 404 pages with any element carrying `data-footfall-404`.

**Exclude yourself:** open your site once with `#footfall-ignore` at the end of the URL.

## AI crawler tracking

Bots don't run JavaScript, so your server forwards bot visits in the background. Get the site's ingest key from Settings.

```js
// Cloudflare Pages: functions/_middleware.js
import { footfallCrawlers } from 'footfall-analytics/server';
export const onRequest = footfallCrawlers({ host: 'https://footfall.you.workers.dev', site: 'mysite', key: 'ff_ingest_…' });
```

```js
// Next.js middleware.ts
import { trackCrawler } from 'footfall-analytics/server';
export function middleware(req, event) {
  const p = trackCrawler(req, { host, site, key });
  if (p) event.waitUntil(p);
}
```

```js
// Express
import { expressCrawlers } from 'footfall-analytics/server';
app.use(expressCrawlers({ host, site, key }));
```

Hits are grouped as **AI user** (a person asked ChatGPT/Claude/Perplexity about your page and it fetched it live), **AI search**, **AI training** and **search engine**.

## Email reports & alerts

Pick one and set it up in Settings → Reports & alerts:

- **Resend:** `npx wrangler secret put RESEND_API_KEY`
- **Cloudflare Email:** uncomment the `[[send_email]]` binding in `wrangler.toml`, then set a "from" address on a domain onboarded to Cloudflare Email.

Spike alerts can also go to a Discord or Slack webhook with no email setup. Crons: alerts every 15 min, cleanup daily at 03:00 UTC, report Mondays 14:00 UTC.

## REST API

Create a key in Settings → API keys.

```bash
curl -H "Authorization: Bearer footfall_…" \
  "https://footfall.you.workers.dev/api/v1/stats/overview?site=mysite&period=30d"
```

| Endpoint | Params |
|---|---|
| `GET /api/v1/sites` | |
| `GET /api/v1/stats/overview` | `compare=false` |
| `GET /api/v1/stats/breakdown` | `dim=source\|ref\|campaign\|medium\|page\|entry\|exit\|country\|region\|city\|device\|browser\|os\|screen\|lang\|returning`, `limit`, `offset`, `search` |
| `GET /api/v1/stats/events` · `props?name=` · `goals` · `funnels` · `funnel?id=` | |
| `GET /api/v1/stats/tools` | `by=page\|tool` (usage per page, or per `tool` event property) |
| `GET /api/v1/stats/journeys` | `from=/page` |
| `GET /api/v1/stats/vitals` · `crawlers` · `retention` · `realtime` | |
| `GET /api/v1/stats/export` | `kind=sessions\|pageviews\|events` (CSV) |

All stats take `site`, `period=today|yesterday|24h|7d|30d|90d|6mo|12mo|custom` (`from`/`to` as `YYYY-MM-DD`) and filters as `f_<dim>=value` (prefix `!` to exclude, `*` wildcards for `f_page`).

## Use with AI agents (MCP)

Create a dedicated key in **Settings → API keys**. It grants read access to analytics for all sites. Keep it private and revoke it in Settings when you finish. The built-in Streamable HTTP endpoint is `https://analytics.example.com/mcp` (also available at `/api/v1/mcp`). Replace the example origin with your Footfall origin. Only Footfall API keys work here.

**Claude Code** — replace `YOUR_KEY` with the key you just created.

```sh
claude mcp add --transport http footfall https://analytics.example.com/mcp --header "Authorization: Bearer YOUR_KEY"
```

**Codex** — set `FOOTFALL_KEY` in the environment where you start Codex. Add this [MCP configuration](https://learn.chatgpt.com/docs/extend/mcp?surface=cli) to `~/.codex/config.toml`.

```toml
[mcp_servers.footfall]
url = "https://analytics.example.com/mcp"
bearer_token_env_var = "FOOTFALL_KEY"
```

Try asking your agent

- How did my site do this week vs last week?
- Which tools have demand but low usage?
- What are AI crawlers reading?

| Task | Tools |
| --- | --- |
| Choose a site and summarize traffic | `list_sites`, `get_snapshot`, `get_overview`, `compare_periods` |
| Explore traffic and usage | `get_breakdown`, `get_tool_usage`, `get_events`, `get_event_properties` |
| Understand conversions | `get_goals`, `list_funnels`, `get_funnel`, `get_journeys` |
| Check site health and audiences | `get_web_vitals`, `get_ai_crawlers`, `get_returning_visitors`, `get_realtime` |

For multiple sites, pass the site ID as `site`. Reports default to `7d` in the site's timezone. Custom ranges use inclusive `from` and `to` dates in YYYY-MM-DD format. For a journey starting at a page, use `from_path` alongside custom dates. Dashboard filters support exclusions such as `{"device":"!Mobile"}` and page patterns such as `{"page":"/pdf/*"}`.

`compare_periods` subtracts period B from period A. It checks up to 100 ranked entries per list and flags truncated rankings. It skips changes where a missing entry could be outside the ranking. Daily visitor counts are most reliable because anonymous hashes rotate daily unless returning tracking is enabled.

## Privacy

- No cookies and no fingerprinting storage. IPs are used only in memory to compute a visitor hash.
- The visitor hash is `sha256(daily salt + site + IP + user agent)`. Each day's salt is deleted, so visits can't be linked across days or traced back to anyone.
- Returning visitors is **off by default**. When enabled, a random ID is stored in `localStorage` and hashed server-side. Mention it in your privacy policy.
- Raw data is deleted after your retention period (default 13 months).

## Limits

D1's free tier gives 5 GB and 5M reads/day. Each pageview is one row in `events` plus a small session row, which is plenty for sites up to a few hundred thousand pageviews a month. Busier sites should move to the Workers Paid plan.

## Repo layout

```
worker/                  the Footfall server (Cloudflare Worker + D1 + dashboard)
packages/footfall-analytics npm package: browser + React + server crawler helpers
packages/create-footfall    `npx create-footfall` installer
```

Local dev: `cd worker && npm i && npm run db:migrate:local && npm run db:seed:local && npm run dev`, then sign in with the password from `.dev.vars`.

MIT License
