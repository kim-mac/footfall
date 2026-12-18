export type EventProps = Record<string, string | number | boolean | null | undefined>;

export interface FootfallOptions {
  /** Your Footfall URL, e.g. https://footfall.you.workers.dev */
  host: string;
  /** Site id from your Footfall settings */
  site: string;
  /** Count returning visitors (stores an anonymous id in localStorage). Must also be enabled for the site. */
  returning?: boolean;
  /** Automatic events: false to disable, or a comma list of outbound,downloads,404,errors (default: all) */
  auto?: string | false;
  /** Track hash-based routes (#/page) as pages */
  hash?: boolean;
  /** Also track on localhost (for testing) */
  dev?: boolean;
}

export function init(opts: FootfallOptions): void;
export function track(name: string, props?: EventProps): void;
export function pageview(): void;
export function optOut(): void;
export function optIn(): void;

export interface TypedTracker<E extends Record<string, EventProps | undefined>> {
  track<K extends keyof E & string>(name: K, ...props: E[K] extends undefined ? [] : [E[K]]): void;
  pageview(): void;
}
export function createTracker<E extends Record<string, EventProps | undefined>>(): TypedTracker<E>;

declare global {
  interface Window {
    footfall?: ((name: string, props?: EventProps) => void) & { q?: unknown[]; pageview?: () => void };
  }
}
