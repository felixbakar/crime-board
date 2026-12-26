// Checks that the public relays accept what the board sends: connect, retained messages of
// different sizes, and delivery to a second connection. Usage: node scripts/probe-relays.mjs [more relay urls]
import { Mqtt } from '../src/core/mqtt.ts';
import { RELAYS } from '../src/core/relays.ts';

const rnd = () => Math.random().toString(36).slice(2, 12);
const open = (url, message = () => {}) => new Promise((ok, no) => {
  const c = new Mqtt(url, 'cb' + rnd(), { up: () => ok(c), down: (r) => no(new Error(r)), message });
});
const within = (p, ms, what) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('timeout ' + what)), ms))]);

let good = 0;
const extra = process.argv.slice(2).map((url) => ({ url }));
for (const { url } of [...RELAYS, ...extra]) {
  const root = 'cb1/probe' + rnd();
  try {
    let t = Date.now();
    const a = await within(open(url), 15000, 'connect');
    console.log(url, 'connected in', Date.now() - t, 'ms');
    const sizes = [300, 30000, 60000, 120000, 250000];
    for (const n of sizes) {
      t = Date.now();
      try { await within(a.publish(`${root}/${n}`, new Uint8Array(n).fill(7), true), 15000, 'publish'); console.log('  published', n, 'in', Date.now() - t, 'ms'); }
      catch (e) { console.log('  publish', n, 'failed:', e.message); break; }
    }
    a.close();
    await new Promise((r) => setTimeout(r, 1500));
    const got = [];
    t = Date.now();
    const b = await within(open(url, (topic, p, r) => got.push(`${p.length}${r ? 'r' : ''}@${Date.now() - t}ms`)), 15000, 'connect 2');
    await within(b.subscribe([root + '/+']), 10000, 'subscribe');
    await new Promise((r) => setTimeout(r, 6000));
    console.log('  retained received:', got.join(', ') || 'nothing');
    // Some relays only hand out retained messages for exact topics.
    if (!got.length) {
      t = Date.now();
      await within(b.subscribe([root + '/300', root + '/60000']), 10000, 'subscribe exact');
      await new Promise((r) => setTimeout(r, 6000));
      console.log('  retained with exact topics:', got.join(', ') || 'nothing');
    }
    // Live delivery between two connections, and removal of retained messages.
    const c = await within(open(url), 15000, 'connect 3');
    got.length = 0; t = Date.now();
    await within(c.publish(root + '/300', new Uint8Array(301), true), 10000, 'live');
    await new Promise((r) => setTimeout(r, 1500));
    console.log('  live:', got.join(', ') || 'nothing');
    for (const n of sizes) await within(c.publish(`${root}/${n}`, new Uint8Array(0), true), 10000, 'clear').catch(() => {});
    b.close(); c.close();
    good++;
  } catch (e) { console.log(url, 'FAILED', e.message); }
}
console.log(good, 'of', RELAYS.length + extra.length, 'relays work');
process.exit(good ? 0 : 1);
