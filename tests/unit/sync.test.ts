// Several devices in one process, talking through in-memory relays.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { relays } from '../broker.mjs';
import { newSecret } from '../../src/core/crypt.ts';
import { randomId } from '../../src/core/doc.ts';
import { answerPairing, waitForPairing } from '../../src/data/pair.ts';
import { ROOM, Store } from '../../src/data/store.ts';
import { Sync, type Role } from '../../src/data/sync.ts';

let net = relays();
class FakeSocket {
  readyState = 0; binaryType = '';
  onopen: (() => void) | null = null; onclose: (() => void) | null = null; onerror: (() => void) | null = null;
  onmessage: ((e: { data: ArrayBuffer }) => void) | null = null;
  private link: { data(b: Uint8Array): void; end(): void } | null = null;
  constructor(url: string) {
    const b = net[new URL(url).hostname as keyof typeof net];
    setTimeout(() => {
      if (!b || b.down) { this.readyState = 3; this.onclose?.(); return; }
      this.readyState = 1;
      this.link = b.attach((x: Buffer) => { const copy = new Uint8Array(x).buffer; setTimeout(() => this.onmessage?.({ data: copy }), 1); }, () => { if (this.readyState === 1) { this.readyState = 3; setTimeout(() => this.onclose?.(), 0); } });
      this.onopen?.();
    }, 2);
  }
  send(b: Uint8Array) { this.link?.data(b); }
  close() { this.readyState = 3; this.link?.end(); }
}
(globalThis as { WebSocket: unknown }).WebSocket = FakeSocket;

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(what: string, f: () => boolean, ms = 6000) { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) assert.fail('waited for ' + what); await wait(15); } }

function device(secret: string, name: string, role: Role = 'phone') {
  const store = new Store();
  store.dev = randomId(8); store.secret = secret; store.name = name; store.ready = true;
  const sync = new Sync(store, role);
  return { store, sync, card: (i: string, f: Record<string, string | number | boolean>, s = 'case1') => store.write([{ s, i, k: 'card', f }]), names: () => store.get().cards.map((c) => c.name).join() };
}
const openCase = (d: ReturnType<typeof device>, id = 'case1') => d.store.write([{ s: ROOM, i: id, k: 'case', f: { name: id, at: 1 } }, { s: ROOM, i: 'room', k: 'room', f: { current: id } }]);

test('what one phone adds shows on the other and on the tv, also when they connect later', async () => {
  net = relays();
  const s = newSecret(), a = device(s, 'Felix'), b = device(s, 'Ett namn'), tv = device(s, 'Tv', 'tv');
  openCase(a); a.card('x', { name: 'Greven', kind: 'victim' });
  await a.sync.start(); await b.sync.start();
  await until('first card', () => b.names() === 'Greven');
  b.card('y', { name: 'Betjänten', kind: 'suspect', at: 5 });
  await until('second card', () => a.names() === 'Greven,Betjänten');
  await until('kept by the relays', () => net['broker.hivemq.com'].kept.size === 4);
  a.sync.stop(); b.sync.stop();
  await tv.sync.start();
  await until('tv', () => tv.names() === 'Greven,Betjänten');
  tv.sync.stop();
});

test('changes made without a connection meet when it is back', async () => {
  net = relays();
  const s = newSecret(), a = device(s, 'A'), b = device(s, 'B');
  openCase(a); a.card('x', { name: 'Greven' });
  await a.sync.start(); await b.sync.start();
  await until('start', () => b.names() === 'Greven');
  for (const r of Object.values(net)) { r.down = true; r.dropAll(); }
  await until('offline', () => a.sync.get().up === 0 && b.sync.get().up === 0);
  a.card('x', { role: 'Godsägare' }); b.card('x', { desc: 'Låg i biblioteket' }); b.card('z', { name: 'Kökspigan', at: 9 });
  for (const r of Object.values(net)) r.down = false;
  a.sync.nudge(); b.sync.nudge();
  await until('merged', () => [a, b].every((d) => d.names() === 'Greven,Kökspigan' && d.store.get().byId.x.role === 'Godsägare' && d.store.get().byId.x.desc === 'Låg i biblioteket'));
  a.sync.stop(); b.sync.stop();
});

test('works through a relay that keeps nothing, and heals one that forgot', async () => {
  net = relays();
  net['broker.hivemq.com'].down = net['test.mosquitto.org'].down = true;
  const s = newSecret(), a = device(s, 'A'), b = device(s, 'B');
  openCase(a); a.card('x', { name: 'Greven' });
  await a.sync.start(); await wait(300); await b.sync.start();
  await until('answer to hello', () => b.names() === 'Greven');
  net['broker.hivemq.com'].down = false;
  a.sync.nudge();
  await until('kept again', () => net['broker.hivemq.com'].kept.size >= 3, 8000);
  a.sync.stop(); b.sync.stop();
});

test('photos are fetched only by those who lack them', async () => {
  net = relays();
  const s = newSecret(), a = device(s, 'A'), tv = device(s, 'Tv', 'tv');
  openCase(a);
  await a.sync.start(); await tv.sync.start();
  const id = a.store.dev + '-foto', bytes = new Uint8Array(150000).map((_, i) => i % 256);
  await a.store.savePhoto(id, bytes);
  a.card('x', { name: 'Greven', photo: id });
  await until('photo on tv', () => tv.store.photos.has(id));
  assert.ok(Buffer.from((await tv.store.photoBytes(id))!).equals(Buffer.from(bytes)));
  const late = device(s, 'B');
  a.sync.stop(); tv.sync.stop();
  await late.sync.start();
  await until('photo on late phone', () => late.store.photos.has(id));
  late.sync.stop();
});

test('nothing readable reaches the relays', async () => {
  net = relays();
  const sent: Buffer[] = [];
  const relay = net['broker.hivemq.com'], attach = relay.attach.bind(relay);
  relay.attach = (x, y) => { const l = attach(x, y); return { data: (d: Uint8Array) => { sent.push(Buffer.from(d)); l.data(d); }, end: l.end }; };
  const s = newSecret(), a = device(s, 'Hemligt namn');
  openCase(a); a.card('x', { name: 'Greven Hemlig' });
  await a.sync.start(); await until('sent', () => relay.kept.size >= 3);
  a.sync.stop();
  const all = Buffer.concat(sent).toString('latin1');
  for (const t of [s, 'Greven', 'Hemligt', 'current']) assert.ok(!all.includes(t), t);
});

test('a deleted case is cleared from the relays', async () => {
  net = relays();
  const a = device(newSecret(), 'A');
  openCase(a); a.card('x', { name: 'Greven' });
  await a.sync.start(); await until('sent', () => net['broker.hivemq.com'].kept.size === 3);
  a.sync.purge('case1');
  await until('cleared', () => net['broker.hivemq.com'].kept.size === 2);
  a.sync.stop();
});

test('a tv gets the board by its code, through any relay', async () => {
  for (const only of ['broker.emqx.io', 'broker.hivemq.com']) {
    net = relays();
    for (const [n, r] of Object.entries(net)) r.down = n !== only;
    const s = newSecret();
    let got = '';
    await waitForPairing('ABCDE', (x) => { got = x; }, () => undefined);
    await answerPairing('ab cde', s);
    await until('secret', () => got === s);
  }
});
