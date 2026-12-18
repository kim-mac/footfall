#!/usr/bin/env node
// npx create-footfall — sets up your own Footfall analytics on Cloudflare in one go.
// Flags: --dir <folder> --name <worker-name> --domain <site.com> --site <id> --password <pw> --yes --dry-run
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { cpSync, existsSync, readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const flag = (name) => { const i = args.indexOf('--' + name); return i !== -1 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : null; };
const has = (name) => args.includes('--' + name);
const DRY = has('dry-run');
const YES = has('yes') || has('y');

const c = { g: (s) => `\x1b[32m${s}\x1b[0m`, d: (s) => `\x1b[2m${s}\x1b[0m`, b: (s) => `\x1b[1m${s}\x1b[0m`, r: (s) => `\x1b[31m${s}\x1b[0m` };
const step = (n, s) => console.log(`\n${c.g('●')} ${c.b(`${n}.`)} ${s}`);
const fail = (msg) => { console.error('\n' + c.r('✖ ' + msg)); process.exit(1); };

function ask(question, { def = '', hidden = false } = {}) {
  if (YES && def) return Promise.resolve(def);
  return new Promise((res) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) {
      rl._writeToOutput = (s) => { if (s.includes(question)) rl.output.write(s); else rl.output.write('*'); };
    }
    rl.question(`  ${question}${def ? c.d(` (${def})`) : ''}: `, (a) => { rl.close(); if (hidden) process.stdout.write('\n'); res(a.trim() || def); });
  });
}

function run(cmd, cmdArgs, { cwd, input, capture = true, allowFail = false } = {}) {
  const shown = `${cmd} ${cmdArgs.join(' ')}`.replace(/--password\s+\S+/, '--password ***');
  if (DRY) { console.log(c.d('  $ ' + shown)); return Promise.resolve({ code: 0, out: '' }); }
  return new Promise((res, rej) => {
    const p = spawn(cmd, cmdArgs, { cwd, shell: process.platform === 'win32', stdio: [input !== undefined ? 'pipe' : 'inherit', capture ? 'pipe' : 'inherit', capture ? 'pipe' : 'inherit'] });
    let out = '';
    if (capture) { p.stdout.on('data', (d) => (out += d)); p.stderr.on('data', (d) => (out += d)); }
    if (input !== undefined) { p.stdin.write(input); p.stdin.end(); }
    p.on('close', (code) => (code === 0 || allowFail ? res({ code, out }) : rej(new Error(`${shown} failed:\n${out.slice(-1500)}`))));
    p.on('error', rej);
  });
}

const wrangler = (cwd, a, o = {}) => run('npx', ['--yes', 'wrangler', ...a], { cwd, ...o });

function templateDir() {
  const bundled = join(here, '..', 'template');
  if (existsSync(join(bundled, 'wrangler.toml'))) return bundled;
  const mono = join(here, '..', '..', '..', 'worker'); // running from the repo
  if (existsSync(join(mono, 'wrangler.toml'))) return mono;
  fail('Could not find the Footfall template');
}

async function main() {
  console.log(`\n${c.b('Footfall')} ${c.d('· cookieless analytics on your own Cloudflare account')}\n`);
  const major = Number(process.versions.node.split('.')[0]);
  if (major < 18) fail('Node 18 or newer is required');

  const dir = resolve(flag('dir') || (await ask('Project folder', { def: 'footfall' })));
  const name = (flag('name') || (await ask('Worker name (becomes <name>.<you>.workers.dev)', { def: 'footfall' }))).toLowerCase().replace(/[^a-z0-9-]/g, '-');
  const domain = (flag('domain') || (await ask('First website domain to track', { def: YES ? 'example.com' : '' }))).toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/^www\./, '');
  if (!domain) fail('A domain is required, e.g. example.com');
  const site = (flag('site') || (await ask('Site id', { def: domain.split('.')[0].replace(/[^a-z0-9-]/g, '') }))).toLowerCase();
  let password = flag('password') || process.env.FOOTFALL_PASSWORD;
  while (!password || password.length < 8) {
    password = await ask('Dashboard password (8+ characters)', { hidden: true });
    if (password.length < 8) console.log(c.r('  Too short'));
  }
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

  step(1, `Creating project in ${dir}`);
  if (existsSync(dir) && readdirSync(dir).length && !DRY) fail(`${dir} is not empty`);
  if (!DRY) {
    cpSync(templateDir(), dir, { recursive: true, filter: (src) => !/node_modules|\.wrangler|\.dev\.vars$/.test(src) });
  }
  console.log(c.d('  copied template'));

  step(2, 'Installing dependencies');
  await run('npm', ['install', '--no-audit', '--no-fund', '--loglevel=error'], { cwd: dir });

  step(3, 'Checking your Cloudflare login');
  const who = await wrangler(dir, ['whoami'], { allowFail: true });
  if (!DRY && (who.code !== 0 || /not authenticated|You are not/i.test(who.out))) {
    console.log('  A browser window will open to log in to Cloudflare…');
    await wrangler(dir, ['login'], { capture: false });
  }

  step(4, 'Creating the D1 database');
  const dbName = name === 'footfall' ? 'footfall' : `${name}-db`;
  let dbId = null;
  const created = await wrangler(dir, ['d1', 'create', dbName], { allowFail: true });
  dbId = (created.out.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i) || [])[0];
  if (!dbId && !DRY) {
    if (!/already exists/i.test(created.out)) fail('Could not create the database:\n' + created.out.slice(-800));
    const info = await wrangler(dir, ['d1', 'info', dbName, '--json']);
    dbId = (info.out.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i) || [])[0];
    if (!dbId) fail('Could not read the existing database id');
    console.log(c.d(`  reusing existing database ${dbName}`));
  }
  if (!DRY) {
    const tomlPath = join(dir, 'wrangler.toml');
    const toml = readFileSync(tomlPath, 'utf8')
      .replace(/^name = ".*"$/m, `name = "${name}"`)
      .replace(/database_name = ".*"/, `database_name = "${dbName}"`)
      .replace(/database_id = ".*"/, `database_id = "${dbId}"`);
    writeFileSync(tomlPath, toml);
    const pkgPath = join(dir, 'package.json');
    writeFileSync(pkgPath, readFileSync(pkgPath, 'utf8').replace(/migrations apply footfall/g, `migrations apply ${dbName}`).replace(/execute footfall/g, `execute ${dbName}`));
  }
  console.log(c.d(`  database ${dbName} ${dbId || ''}`));

  step(5, 'Creating tables');
  await wrangler(dir, ['d1', 'migrations', 'apply', dbName, '--remote'], { input: 'y\n' });

  step(6, 'Deploying the Worker');
  await run('npm', ['run', 'build'], { cwd: dir });
  const dep = await wrangler(dir, ['deploy']);
  const url = (dep.out.match(/https:\/\/[^\s]+\.workers\.dev/) || [])[0] || `https://${name}.<your-subdomain>.workers.dev`;

  step(7, 'Saving secrets');
  await wrangler(dir, ['secret', 'put', 'DASHBOARD_PASSWORD'], { input: password + '\n' });
  await wrangler(dir, ['secret', 'put', 'SESSION_SECRET'], { input: randomBytes(32).toString('hex') + '\n' });

  step(8, `Adding ${domain}`);
  const ingest = 'ff_ingest_' + randomBytes(18).toString('base64url').replace(/[^A-Za-z0-9]/g, '');
  const esc = (s) => s.replace(/'/g, "''");
  const sql = `INSERT OR IGNORE INTO sites (id, domain, name, timezone, track_returning, share_token, ingest_key, created_at) VALUES ('${esc(site)}', '${esc(domain)}', '${esc(site)}', '${esc(tz)}', 0, NULL, '${ingest}', ${Date.now()});`;
  // a file avoids shell-quoting problems on Windows
  if (!DRY) writeFileSync(join(dir, 'first-site.sql'), sql + '\n');
  await wrangler(dir, ['d1', 'execute', dbName, '--remote', '--file', 'first-site.sql']);

  console.log(`\n${c.g('✔ Footfall is live!')}\n`);
  console.log(`  Dashboard   ${c.b(url)}`);
  console.log(`  Password    the one you just entered\n`);
  console.log(`  Add this to the <head> of ${domain}:\n`);
  console.log(`  ${c.g(`<script defer src="${url}/t.js" data-site="${site}"></script>`)}\n`);
  console.log(c.d('  Or with npm:  npm i footfall-analytics  →  init({ host: "' + url + '", site: "' + site + '" })'));
  console.log(c.d('  Exclude your own visits: open your site once with #footfall-ignore at the end of the URL.'));
  console.log(c.d(`  Update later: cd ${dir} && npm run deploy\n`));
}

main().catch((e) => fail(e.message));
