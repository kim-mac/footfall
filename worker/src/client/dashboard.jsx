import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { HugeiconsIcon } from '@hugeicons/react';
import SidebarLeft01Icon from '@hugeicons/core-free-icons/SidebarLeft01Icon';
import Menu01Icon from '@hugeicons/core-free-icons/Menu01Icon';
import Globe02Icon from '@hugeicons/core-free-icons/Globe02Icon';
import Calendar03Icon from '@hugeicons/core-free-icons/Calendar03Icon';
import Download04Icon from '@hugeicons/core-free-icons/Download04Icon';
import UserMultiple02Icon from '@hugeicons/core-free-icons/UserMultiple02Icon';
import Cursor01Icon from '@hugeicons/core-free-icons/Cursor01Icon';
import ViewIcon from '@hugeicons/core-free-icons/ViewIcon';
import Layers01Icon from '@hugeicons/core-free-icons/Layers01Icon';
import ChartUpIcon from '@hugeicons/core-free-icons/ChartUpIcon';
import Timer02Icon from '@hugeicons/core-free-icons/Timer02Icon';
import FlashIcon from '@hugeicons/core-free-icons/FlashIcon';
import ArrowRight02Icon from '@hugeicons/core-free-icons/ArrowRight02Icon';
import ArrowUp02Icon from '@hugeicons/core-free-icons/ArrowUp02Icon';
import ArrowDown02Icon from '@hugeicons/core-free-icons/ArrowDown02Icon';
import DashboardSquare01Icon from '@hugeicons/core-free-icons/DashboardSquare01Icon';
import Activity01Icon from '@hugeicons/core-free-icons/Activity01Icon';
import Target02Icon from '@hugeicons/core-free-icons/Target02Icon';
import Route01Icon from '@hugeicons/core-free-icons/Route01Icon';
import DashboardSpeed01Icon from '@hugeicons/core-free-icons/DashboardSpeed01Icon';
import RoboticIcon from '@hugeicons/core-free-icons/RoboticIcon';
import Settings02Icon from '@hugeicons/core-free-icons/Settings02Icon';
import Logout03Icon from '@hugeicons/core-free-icons/Logout03Icon';
import Login03Icon from '@hugeicons/core-free-icons/Login03Icon';
import Search01Icon from '@hugeicons/core-free-icons/Search01Icon';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Card } from './ui/card';
import { Dialog, DialogContent, DialogTitle } from './ui/dialog';
import { Input } from './ui/input';
import { NativeSelect } from './ui/native-select';
import { Skeleton } from './ui/skeleton';
import { Switch } from './ui/switch';

const icons = {
  sidebar: SidebarLeft01Icon, menu: Menu01Icon, globe: Globe02Icon,
  calendar: Calendar03Icon, download: Download04Icon, visitors: UserMultiple02Icon,
  visits: Cursor01Icon, pageviews: ViewIcon, views_per_visit: Layers01Icon,
  bounce_rate: ChartUpIcon, avg_duration: Timer02Icon, events: FlashIcon,
  arrow: ArrowRight02Icon, up: ArrowUp02Icon, down: ArrowDown02Icon,
  overview: DashboardSquare01Icon, realtime: Activity01Icon, goals: Target02Icon,
  journeys: Route01Icon, performance: DashboardSpeed01Icon, crawlers: RoboticIcon,
  settings: Settings02Icon, logout: Logout03Icon, login: Login03Icon, search: Search01Icon,
};

function Icon({ name, size = 16 }) {
  return <HugeiconsIcon icon={icons[name]} size={size} strokeWidth={1.7} aria-hidden="true" />;
}

function Logo() {
  return <svg viewBox="0 0 32 32" aria-hidden="true">
    <rect width="32" height="32" rx="9" fill="#a9ddff" />
    <path d="M8 22V16M13 22V10M18 22V13M23 22V7" stroke="#154972" strokeWidth="3" strokeLinecap="round" />
  </svg>;
}

// Reports bind their handlers immediately after mounting the surrounding controls.
const roots = new Map();
function mount(host, node) {
  if (!roots.has(host)) roots.set(host, createRoot(host));
  flushSync(() => roots.get(host).render(node));
}
export function dispose(host) {
  for (const [element, root] of [...roots].reverse()) {
    if (host.contains(element)) {
      root.unmount();
      roots.delete(element);
    }
  }
}

export function login(host, message) {
  mount(host, <div className="login">
    <Card className="card">
      <form id="lf">
        <h1><Logo />Footfall</h1>
        <p className="muted">Sign in to your analytics dashboard</p>
        <label htmlFor="pw">Dashboard password</label>
        <Input className="ctl" type="password" id="pw" placeholder="Enter password" autoComplete="current-password" autoFocus />
        <Button className="btn primary" type="submit">Sign in <Icon name="login" /></Button>
        <div className="err" id="le" role="alert">{message}</div>
      </form>
    </Card>
  </div>);
}

function Picker({ id, label, icon, options, value, className = '' }) {
  return <label className={'picker ' + className}>
    <Icon name={icon} />
    <NativeSelect className="ctl" aria-label={label} id={id} defaultValue={value}>
      {options.map(([key, text]) => <option key={key} value={key}>{text}</option>)}
    </NativeSelect>
  </label>;
}

export function shell(host, state, tabs, periods, admin, shared, compare) {
  const sites = state.me.sites.map(s => [s.id, s.name || s.id]);
  mount(host, <div className="shell">
    <aside id="sidebar" aria-label="Dashboard">
      <div className="brand"><Logo /><span>Footfall</span>
        <Button variant="ghost" size="icon" id="collapse" aria-controls="sidebar"><Icon name="sidebar" /></Button>
      </div>
      {sites.length > 0 && <Picker id="site" className="site" icon="globe" label="Site" options={sites} value={state.site} />}
      <nav className="tabs" id="tabs">
        {tabs.map(([key, label]) => [
          key === 'overview' ? <small key="analytics">Analytics</small> : key === 'performance' ? <small key="insights">Insights</small> : null,
          <Button key={key} variant="ghost" data-tab={key} title={label} aria-label={label}><Icon name={key} /><span>{label}</span></Button>,
        ])}
      </nav>
      {admin && <Button variant="ghost" id="logout" title="Sign out" aria-label="Sign out"><Icon name="logout" /><span>Sign out</span></Button>}
    </aside>
    <div id="shade" />
    <main className="wrap">
      <header className="toolbar">
        <div className="heading">
          <Button variant="ghost" size="icon" id="menu" aria-controls="sidebar" aria-label="Open navigation"><Icon name="menu" /></Button>
          <h1 id="viewTitle" />
          <button className="live" id="live" title="Visitors active in the last 5 minutes"><i /><span id="liveN">0</span> live</button>
        </div>
        <Picker id="period" icon="calendar" label="Period" options={periods} value={state.period} />
        <span id="custom" className={'row-flex' + (state.period === 'custom' ? '' : ' hidden')}>
          <Input className="ctl" type="date" aria-label="Start date" id="from" defaultValue={state.from} />
          <Icon name="arrow" />
          <Input className="ctl" type="date" aria-label="End date" id="to" defaultValue={state.to} />
        </span>
        <label className="switch" title="Compare with the previous period">
          <Switch id="cmp" defaultChecked={state.compare} onCheckedChange={compare} />Compare
        </label>
        {!shared && <Picker id="export" className="export" icon="download" label="Export CSV"
          options={[['', 'Export'], ['sessions', 'Visits (CSV)'], ['pageviews', 'Pageviews (CSV)'], ['events', 'Events (CSV)']]} />}
      </header>
      <div className="filters" id="filters" />
      <div id="view" />
      {shared && <p className="note" style={{marginTop: 24}}>Shared read-only dashboard · Cookieless analytics by Footfall</p>}
    </main>
  </div>);
}

export function metrics(host, rows, active, choose) {
  mount(host, rows.map(({key, label, value, path, change, trend, missing}) =>
    <button key={key} className={'card kpi' + (active === key ? ' on' : '')} data-m={key}
      aria-pressed={key === 'events' ? undefined : active === key} onClick={() => choose(key)}>
      <span className="l"><Icon name={key} />{label}</span>
      <span className="v">{value}</span>
      <span className="trend">
        {change == null ? <span className="c flat">{missing ? '–' : ''}</span> : <Badge variant="outline" className={'c ' + trend}>
          {change !== 0 && <Icon name={change > 0 ? 'up' : 'down'} size={12} />}{Math.abs(change)}%
        </Badge>}
        {key === 'events' ? <Icon name="arrow" /> : path && <svg aria-hidden="true" className="spark" viewBox="0 0 80 30">
          <path d={path + 'L80 30H0Z'} fill="currentColor" opacity=".11" />
          <path d={path} fill="none" stroke="currentColor" strokeWidth="1.7" />
        </svg>}
      </span>
    </button>
  ));
}

export function settingsSwitch(host, checked, onChange) {
  mount(host, <Switch defaultChecked={checked} onCheckedChange={onChange} />);
}

const dialogHost = document.createElement('div');
export function closeModal() { dispose(dialogHost); }

export function modal(title, eventFilter) {
  closeModal();
  const previous = document.activeElement;
  mount(dialogHost, <Dialog open onOpenChange={open => { if (!open) closeModal(); }}>
    <DialogContent className="card modal" aria-describedby={undefined}
      onCloseAutoFocus={event => { event.preventDefault(); previous?.focus(); }}>
      <div className="modal-head"><DialogTitle>{title}</DialogTitle></div>
      <div className="modal-body" id="mb">
        {eventFilter
          ? <Button className="btn sm" id="fe" variant="outline" size="sm">Filter dashboard by this event</Button>
          : <label className="search"><Icon name="search" /><Input className="ctl" id="ds" aria-label="Search" placeholder="Search…" /></label>}
        <div id={eventFilter ? 'pt' : 'dt'}><Skeleton className="empty loading" role="status">Loading…</Skeleton></div>
      </div>
    </DialogContent>
  </Dialog>);
  return document.getElementById('mb');
}
