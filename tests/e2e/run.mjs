// End-to-end tests against the built site. Usage: node tests/e2e/run.mjs [filter]
// BROWSER=webkit runs the engine iPhones use. The relays are replaced by brokers in memory.
import { cpSync, existsSync, mkdtempSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as pw from 'playwright';
import { relays } from '../broker.mjs';
import { serve } from './server.mjs';
import { tests } from './tests.mjs';

if (!existsSync('dist/index.html')) throw new Error('Run `npm run build` first');
const engine = process.env.BROWSER ?? 'chromium';
const filter = process.argv[2] ?? '';
const browser = await pw[engine].launch();
let dir = 'dist';
const site = await serve(() => dir);

/** A second build with another version number, to test the update path. */
function nextVersion() {
  const tmp = mkdtempSync(join(tmpdir(), 'crime-board-'));
  execFileSync('node', ['build.mjs', '--version=99.0.0'], { stdio: 'ignore' });
  cpSync('dist', tmp, { recursive: true });
  execFileSync('node', ['build.mjs'], { stdio: 'ignore' });
  return tmp;
}

let failed = 0, passed = 0;
for (const [name, fn, opts = {}] of tests) {
  if (filter && !name.toLowerCase().includes(filter.toLowerCase())) continue;
  const errors = [], contexts = [], pages = [];
  const net = relays();
  const device = async (kind, extra = {}) => {
    const context = await browser.newContext({
      viewport: kind === 'tv' ? { width: 1920, height: 1080 } : { width: 390, height: 844 }, ...(kind === 'tv' || engine === 'firefox' ? {} : { hasTouch: true, isMobile: true }),
      locale: 'sv-SE', timezoneId: 'Europe/Stockholm', acceptDownloads: true, serviceWorkers: opts.sw ? 'allow' : 'block', reducedMotion: 'reduce', ...extra,
    });
    contexts.push(context);
    await context.routeWebSocket(/^wss:/, (ws) => {
      const b = net[new URL(ws.url()).hostname];
      if (!b) { errors.push('unknown relay ' + ws.url()); ws.close(); return; }
      if (b.down) { ws.close(); return; }
      const l = b.attach((x) => ws.send(Buffer.from(x)), () => ws.close());
      ws.onMessage((m) => l.data(m)); ws.onClose(() => l.end());
    });
    const page = await context.newPage();
    pages.push(page);
    page.on('pageerror', (e) => errors.push(`${kind} page error: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error' && !(opts.expect ?? []).some((x) => m.text().includes(x))) errors.push(`${kind} console: ${m.text()}`); });
    page.on('request', (r) => { if (!r.url().startsWith(site.url) && !/^(blob|data|wss):/.test(r.url())) errors.push(`request outside the app: ${r.url()}`); });
    return page;
  };
  dir = 'dist';
  const t0 = Date.now();
  try {
    await fn({ device, net, url: site.url, publish: (d) => { dir = d; }, nextVersion });
    if (errors.length) throw new Error(errors.join('\n'));
    passed++; console.log(`ok    ${name} (${Date.now() - t0} ms)`);
  } catch (e) {
    failed++; console.log(`FAIL  ${name}\n${String(e.stack ?? e).split('\n').slice(0, 14).map((l) => '      ' + l).join('\n')}`);
    if (errors.length) console.log('      ' + errors.join('\n      '));
    if (process.env.SHOTS) for (const [i, p] of pages.entries()) await p.screenshot({ path: `${process.env.SHOTS}/fail-${name.replace(/\W+/g, '-')}-${i}.png` }).catch(() => {});
  }
  for (const c of contexts) await c.close();
}
await browser.close();
site.close();
console.log(`${passed} passed, ${failed} failed (${engine})`);
process.exit(failed ? 1 : 0);
