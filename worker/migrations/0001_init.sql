-- Footfall schema v2

CREATE TABLE IF NOT EXISTS sites (
  id              TEXT PRIMARY KEY,               -- short id used in the snippet, e.g. "filekit"
  domain          TEXT NOT NULL,                  -- allowed hostname (subdomains allowed)
  name            TEXT,
  timezone        TEXT NOT NULL DEFAULT 'UTC',    -- IANA zone used for charts and reports
  track_returning INTEGER NOT NULL DEFAULT 0,     -- 1 = accept the anonymous long-lived id
  share_token     TEXT,                           -- public read-only dashboard token (NULL = off)
  ingest_key      TEXT NOT NULL,                  -- secret for server-side crawler logging
  created_at      INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  id           TEXT PRIMARY KEY,
  site_id      TEXT NOT NULL,
  visitor      TEXT NOT NULL,     -- daily-rotating anonymous hash
  uid          TEXT,              -- hashed long-lived id (only when track_returning = 1)
  is_returning INTEGER NOT NULL DEFAULT 0,
  start_ts     INTEGER NOT NULL,
  last_ts      INTEGER NOT NULL,
  pageviews    INTEGER NOT NULL DEFAULT 0,
  events       INTEGER NOT NULL DEFAULT 0,  -- interaction events (errors excluded)
  duration_ms  INTEGER NOT NULL DEFAULT 0,  -- engaged (visible) time across pages
  entry_path   TEXT,
  exit_path    TEXT,
  source       TEXT,
  ref_host     TEXT,
  ref_url      TEXT,
  utm_source   TEXT,
  utm_medium   TEXT,
  utm_campaign TEXT,
  utm_content  TEXT,
  utm_term     TEXT,
  country      TEXT,
  region       TEXT,
  city         TEXT,
  device       TEXT,
  browser      TEXT,
  os           TEXT,
  screen       TEXT,
  lang         TEXT
);
CREATE INDEX IF NOT EXISTS idx_sessions_site_start ON sessions (site_id, start_ts);
CREATE INDEX IF NOT EXISTS idx_sessions_site_visitor ON sessions (site_id, visitor, last_ts);
CREATE INDEX IF NOT EXISTS idx_sessions_site_last ON sessions (site_id, last_ts);
CREATE INDEX IF NOT EXISTS idx_sessions_site_uid ON sessions (site_id, uid, start_ts);

CREATE TABLE IF NOT EXISTS events (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  site_id     TEXT NOT NULL,
  session_id  TEXT NOT NULL,
  visitor     TEXT NOT NULL,
  ts          INTEGER NOT NULL,
  type        TEXT NOT NULL,       -- 'pageview' | 'event'
  name        TEXT,                -- event name
  path        TEXT,
  pid         TEXT,                -- client pageview id (engagement/vitals updates)
  duration_ms INTEGER,             -- engaged time on this page
  scroll      INTEGER,             -- max scroll depth %
  lcp         REAL,
  inp         REAL,
  cls         REAL,
  fcp         REAL,
  ttfb        REAL,
  props       TEXT                 -- JSON object for custom event properties
);
CREATE INDEX IF NOT EXISTS idx_events_site_ts ON events (site_id, ts);
CREATE INDEX IF NOT EXISTS idx_events_session ON events (session_id, ts);
CREATE INDEX IF NOT EXISTS idx_events_pid ON events (pid);
CREATE INDEX IF NOT EXISTS idx_events_site_name ON events (site_id, name, ts);

CREATE TABLE IF NOT EXISTS crawls (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  site_id  TEXT NOT NULL,
  ts       INTEGER NOT NULL,
  bot      TEXT NOT NULL,         -- 'GPTBot', 'ChatGPT-User', 'ClaudeBot', 'Googlebot', ...
  owner    TEXT,                  -- 'OpenAI', 'Anthropic', ...
  kind     TEXT NOT NULL,         -- 'ai_user' | 'ai_search' | 'ai_training' | 'search' | 'other'
  path     TEXT,
  status   INTEGER
);
CREATE INDEX IF NOT EXISTS idx_crawls_site_ts ON crawls (site_id, ts);

CREATE TABLE IF NOT EXISTS goals (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  site_id    TEXT NOT NULL,
  name       TEXT NOT NULL,
  kind       TEXT NOT NULL,       -- 'event' | 'page'
  match      TEXT NOT NULL,       -- event name, or path pattern with * wildcards
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS funnels (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  site_id    TEXT NOT NULL,
  name       TEXT NOT NULL,
  steps      TEXT NOT NULL,       -- JSON [{kind:'page'|'event', match:'...', label?:'...'}]
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS api_keys (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT NOT NULL,
  prefix     TEXT NOT NULL,
  key_hash   TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  last_used  INTEGER
);

CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT
);

CREATE TABLE IF NOT EXISTS salts (
  day  TEXT PRIMARY KEY,
  salt TEXT NOT NULL
);
