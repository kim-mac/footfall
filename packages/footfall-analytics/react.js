// React / Next.js: render <Footfall host="…" site="…" /> once, e.g. in your root layout.
'use client';
import { useEffect } from 'react';
import { init } from './index.js';

export function Footfall(props) {
  useEffect(() => {
    init(props);
    // init is idempotent; props are read once on mount
  }, []);
  return null;
}

export { track, pageview, optOut, optIn, createTracker } from './index.js';
