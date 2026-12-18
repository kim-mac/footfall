export interface CrawlerOptions {
  /** Your Footfall URL */
  host: string;
  /** Site id */
  site: string;
  /** The site's ingest key (Settings → site → AI crawler tracking) */
  key: string;
  status?: number;
}
export function isCrawler(userAgent: string | null | undefined): boolean;
export function trackCrawler(request: Request | { headers: any; url: string }, opts: CrawlerOptions): Promise<unknown> | null;
export function footfallCrawlers(opts: CrawlerOptions): (context: { request: Request; next: () => Promise<Response>; waitUntil: (p: Promise<unknown>) => void }) => Promise<Response>;
export function expressCrawlers(opts: CrawlerOptions): (req: any, res: any, next: () => void) => void;
