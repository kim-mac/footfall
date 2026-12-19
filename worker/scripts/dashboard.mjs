import { build } from 'esbuild';
import { readFile } from 'node:fs/promises';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { HugeiconsIcon } from '@hugeicons/react';
import ArrowRight02Icon from '@hugeicons/core-free-icons/ArrowRight02Icon';
import Cancel01Icon from '@hugeicons/core-free-icons/Cancel01Icon';
import Copy01Icon from '@hugeicons/core-free-icons/Copy01Icon';
import Globe02Icon from '@hugeicons/core-free-icons/Globe02Icon';
import Add01Icon from '@hugeicons/core-free-icons/Add01Icon';
import UserMultiple02Icon from '@hugeicons/core-free-icons/UserMultiple02Icon';
import RoboticIcon from '@hugeicons/core-free-icons/RoboticIcon';
import Layers01Icon from '@hugeicons/core-free-icons/Layers01Icon';
import Search01Icon from '@hugeicons/core-free-icons/Search01Icon';
import ArrowDown02Icon from '@hugeicons/core-free-icons/ArrowDown02Icon';

import GoogleIcon from '@hugeicons/core-free-icons/GoogleIcon';
import NewTwitterIcon from '@hugeicons/core-free-icons/NewTwitterIcon';
import ChatGptIcon from '@hugeicons/core-free-icons/ChatGptIcon';
import PerplexityAiIcon from '@hugeicons/core-free-icons/PerplexityAiIcon';
import ClaudeIcon from '@hugeicons/core-free-icons/ClaudeIcon';
import GoogleGeminiIcon from '@hugeicons/core-free-icons/GoogleGeminiIcon';
import RedditIcon from '@hugeicons/core-free-icons/RedditIcon';
import Linkedin01Icon from '@hugeicons/core-free-icons/Linkedin01Icon';
import Facebook01Icon from '@hugeicons/core-free-icons/Facebook01Icon';
import InstagramIcon from '@hugeicons/core-free-icons/InstagramIcon';
import YoutubeIcon from '@hugeicons/core-free-icons/YoutubeIcon';
import GithubIcon from '@hugeicons/core-free-icons/GithubIcon';
import BingIcon from '@hugeicons/core-free-icons/BingIcon';
import TiktokIcon from '@hugeicons/core-free-icons/TiktokIcon';
import BlueskyIcon from '@hugeicons/core-free-icons/BlueskyIcon';
import ThreadsIcon from '@hugeicons/core-free-icons/ThreadsIcon';
import DiscordIcon from '@hugeicons/core-free-icons/DiscordIcon';

// The report tables still use HTML templates. Only serialize the icons they need.
const icons = {
  'source:Google': GoogleIcon,
  'source:X': NewTwitterIcon,
  'source:ChatGPT': ChatGptIcon,
  'source:Perplexity': PerplexityAiIcon,
  'source:Claude': ClaudeIcon,
  'source:Gemini': GoogleGeminiIcon,
  'source:Reddit': RedditIcon,
  'source:LinkedIn': Linkedin01Icon,
  'source:Facebook': Facebook01Icon,
  'source:Instagram': InstagramIcon,
  'source:YouTube': YoutubeIcon,
  'source:GitHub': GithubIcon,
  'source:Bing': BingIcon,
  'source:TikTok': TiktokIcon,
  'source:Bluesky': BlueskyIcon,
  'source:Threads': ThreadsIcon,
  'source:Discord': DiscordIcon,

  arrow: ArrowRight02Icon, close: Cancel01Icon, copy: Copy01Icon, globe: Globe02Icon,
  add: Add01Icon, visitors: UserMultiple02Icon, crawlers: RoboticIcon,
  views_per_visit: Layers01Icon, search: Search01Icon, down: ArrowDown02Icon,
};
const markup = Object.fromEntries(Object.entries(icons).map(([name, icon]) => [
  name, renderToStaticMarkup(createElement(HugeiconsIcon, { icon, size: 16, 'aria-hidden': true })),
]));
const license = await readFile('src/client/ui/LICENSE.txt', 'utf8');
const hugeicons = await readFile('node_modules/@hugeicons/core-free-icons/LICENSE.md', 'utf8');
await build({
  entryPoints: ['src/client/app.js'],
  outfile: 'src/client/build/app.min.js',
  bundle: true, minify: true, jsx: 'automatic', target: 'es2020',
  define: { REPORT_ICONS: JSON.stringify(markup) },
  banner: { js: '/*! ' + license + '\n' + hugeicons + ' */' },
});
