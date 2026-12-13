# tally-analytics

Browser, React and server helpers for [Tally](https://github.com/kim-mac/tally), cookieless analytics you host on Cloudflare.

```bash
npm i tally-analytics
```

```js
import { init, track } from 'tally-analytics';
init({ host: 'https://tally.you.workers.dev', site: 'mysite' });
track('convert_done', { tool: 'png-to-jpg' });
```

React / Next.js:

```tsx
import { Tally } from 'tally-analytics/react';
<Tally host="https://tally.you.workers.dev" site="mysite" />
```

AI crawler tracking (Cloudflare Pages `functions/_middleware.js`):

```js
import { tallyCrawlers } from 'tally-analytics/server';
export const onRequest = tallyCrawlers({ host: 'https://tally.you.workers.dev', site: 'mysite', key: 'tk_ingest_…' });
```

Also exported: `pageview()`, `optOut()`, `optIn()`, `createTracker<Events>()`, plus `trackCrawler()` and `expressCrawlers()` from `/server`. See the main README for everything else.
