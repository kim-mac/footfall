# footfall-analytics

Browser, React and server helpers for [Footfall](https://github.com/kim-mac/footfall), cookieless analytics you host on Cloudflare.

```bash
npm i footfall-analytics
```

```js
import { init, track } from 'footfall-analytics';
init({ host: 'https://footfall.you.workers.dev', site: 'mysite' });
track('convert_done', { tool: 'png-to-jpg' });
```

React / Next.js:

```tsx
import { Footfall } from 'footfall-analytics/react';
<Footfall host="https://footfall.you.workers.dev" site="mysite" />
```

AI crawler tracking (Cloudflare Pages `functions/_middleware.js`):

```js
import { footfallCrawlers } from 'footfall-analytics/server';
export const onRequest = footfallCrawlers({ host: 'https://footfall.you.workers.dev', site: 'mysite', key: 'ff_ingest_…' });
```

Also exported: `pageview()`, `optOut()`, `optIn()`, `createTracker<Events>()`, plus `trackCrawler()` and `expressCrawlers()` from `/server`. See the main README for everything else.
