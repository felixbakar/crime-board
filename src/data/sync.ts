// Keeps this device and the others alike. Every record is one retained, encrypted message on the
// relays, so a phone or tv that connects later gets the whole board at once. Relays that do not
// keep messages are covered by the other devices, which send theirs again when someone says hello.
import { parseEnt, randomId, stamp, type Ent } from '../core/doc.ts';
import { Mqtt } from '../core/mqtt.ts';
import { fromUtf8, openRoom, seal, unseal, utf8, type RoomKey } from '../core/crypt.ts';
import { RELAYS, type Relay } from '../core/relays.ts';
import { dbGet, dbPut } from './db.ts';
import { keyOf, ROOM, type Store } from './store.ts';

export type Role = 'phone' | 'tv';
export interface Peer { dev: string; name: string; role: Role; seen: number }
export interface SyncState { up: number; pending: number; fresh: boolean; peers: Peer[] }

const HELLO = 25000;
const PEER_GONE = 65000;

class Link {
  mq: Mqtt | null = null;
  up = false;
  /** All kept messages have most likely arrived, so what is missing here is missing there. */
  synced = false;
  tries = 0;
  retry: ReturnType<typeof setTimeout> | undefined;
  quiet: ReturnType<typeof setTimeout> | undefined;
  answer: ReturnType<typeof setTimeout> | undefined;
  answered = 0;
  seen = new Map<string, string>();
  scope = '';
  relay: Relay;
  constructor(relay: Relay) { this.relay = relay; }
}

export class Sync {
  private links = RELAYS.map((r) => new Link(r));
  private room: RoomKey | null = null;
  private base = '';
  private on = false;
  private pending = 0;
  private peers = new Map<string, Peer>();
  private listeners = new Set<() => void>();
  private state: SyncState = { up: 0, pending: 0, fresh: false, peers: [] };
  private beat: ReturnType<typeof setInterval> | undefined;
  private healing: ReturnType<typeof setTimeout> | undefined;
  /** Photos that each relay has confirmed. */
  private sent: { [photo: string]: string[] } = {};
  private wanted = new Map<string, { step: number; timer: ReturnType<typeof setTimeout> | undefined }>();
  /** When each photo was last sent again on request. */
  private answered = new Map<string, number>();
  private unsub: (() => void) | null = null;
  private store: Store;
  private role: Role;

  constructor(store: Store, role: Role) { this.store = store; this.role = role; }

  subscribe = (f: () => void): (() => void) => { this.listeners.add(f); return () => { this.listeners.delete(f); }; };
  get = (): SyncState => this.state;
  private tell() {
    const now = Date.now();
    this.peers.forEach((p, k) => { if (now - p.seen > PEER_GONE) this.peers.delete(k); });
    this.state = { up: this.links.filter((l) => l.up).length, pending: this.pending, fresh: this.links.some((l) => l.synced), peers: Array.from(this.peers.values()).sort((a, b) => (a.name < b.name ? -1 : 1)) };
    this.listeners.forEach((f) => f());
  }

  async start(): Promise<void> {
    if (this.on || !this.store.secret) return;
    this.on = true;
    this.room = await openRoom(this.store.secret);
    this.sent = (await dbGet<typeof this.sent>('kv', 'sent')) || {};
    if (!this.on) return;
    this.base = 'cb1/' + this.room.id;
    this.store.onLocal = (list) => { for (const l of this.links) if (l.up) for (const e of list) this.push(l, e); };
    this.unsub = this.store.subscribe(() => this.follow());
    for (const l of this.links) this.connect(l);
    this.beat = setInterval(() => { this.hello(false); this.tell(); }, HELLO);
    this.follow();
  }

  stop() {
    this.on = false;
    clearInterval(this.beat); clearTimeout(this.healing);
    if (this.unsub) this.unsub();
    this.store.onLocal = () => undefined;
    this.wanted.forEach((w) => clearTimeout(w.timer)); this.wanted.clear();
    for (const l of this.links) { clearTimeout(l.retry); clearTimeout(l.quiet); clearTimeout(l.answer); l.answer = undefined; if (l.mq) l.mq.close(); l.mq = null; l.up = l.synced = false; l.seen.clear(); l.scope = ''; l.tries = 0; }
    this.peers.clear(); this.pending = 0;
    this.tell();
  }

  /** The app came back to the front or the network returned: do not wait for the next retry. */
  nudge() {
    if (!this.on) return;
    for (const l of this.links) if (!l.mq) { l.tries = 0; clearTimeout(l.retry); this.connect(l); }
    this.hello(false);
  }

  private connect(l: Link) {
    if (!this.on || l.mq) return;
    const mq: Mqtt = new Mqtt(l.relay.url, 'cb' + randomId(14), {
      up: () => { l.up = true; l.tries = 0; l.seen.clear(); this.listen(l); this.tell(); },
      down: () => {
        if (l.mq !== mq) return;
        l.mq = null; l.up = l.synced = false; l.scope = '';
        clearTimeout(l.quiet);
        l.tries++;
        if (this.on) l.retry = setTimeout(() => this.connect(l), Math.min(30000, 800 * Math.pow(1.8, l.tries)) * (0.8 + Math.random() * 0.4));
        this.tell();
      },
      message: (topic, payload) => { void this.message(l, topic, payload); },
    });
    l.mq = mq;
  }

  /** Subscribes to the board and to the case that is open. */
  private listen(l: Link) {
    if (!l.mq || !l.up) return;
    const scope = this.store.get().room.current;
    const add = l.scope === '' ? [`${this.base}/e/${ROOM}/+`, `${this.base}/l`] : [];
    if (l.scope === '') l.scope = ROOM;
    if (scope && l.scope !== scope) {
      if (l.scope !== ROOM) l.mq.unsubscribe([`${this.base}/e/${l.scope}/+`]).catch(() => undefined);
      l.scope = scope; add.push(`${this.base}/e/${scope}/+`);
    }
    if (!add.length) return;
    l.synced = false;
    l.mq.subscribe(add).then(() => { this.settle(l); this.hello(true, l); }).catch(() => undefined);
  }

  /** Waits until kept messages have stopped coming, then sends what the relay lacks. */
  private settle(l: Link) {
    clearTimeout(l.quiet);
    l.quiet = setTimeout(() => { if (!l.up) return; l.synced = true; this.reconcile(l); this.photosUp(l); this.tell(); }, l.relay.keeps ? 2500 : 1200);
  }

  private scopes(): string[] { const c = this.store.get().room.current; return c ? [ROOM, c] : [ROOM]; }

  private reconcile(l: Link) {
    for (const s of this.scopes()) for (const e of this.store.scope(s)) if (l.seen.get(keyOf(e.s, e.i)) !== stamp(e)) this.push(l, e);
  }

  /** After changes from others: lets every relay catch up, calmly, since the sender does it too. */
  private heal() {
    clearTimeout(this.healing);
    this.healing = setTimeout(() => { for (const l of this.links) if (l.synced) this.reconcile(l); }, (this.role === 'tv' ? 7000 : 3000) + Math.random() * 1500);
  }

  private publish(l: Link, topic: string, data: Uint8Array | null, keep: boolean): Promise<void> {
    const mq = l.mq, room = this.room;
    if (!mq || !room) return Promise.reject(new Error('offline'));
    this.pending++; this.tell();
    const work = (data ? seal(room.key, topic, data) : Promise.resolve(new Uint8Array(0))).then((b) => mq.publish(topic, b, keep));
    const done = () => { this.pending = Math.max(0, this.pending - 1); this.tell(); };
    work.then(done, done);
    return work;
  }

  private push(l: Link, e: Ent) {
    const key = keyOf(e.s, e.i), st = stamp(e);
    l.seen.set(key, st);
    this.publish(l, `${this.base}/e/${key}`, utf8(JSON.stringify(e)), true).catch(() => { if (l.seen.get(key) === st) l.seen.delete(key); });
  }

  private hello(ask: boolean, only?: Link) {
    const msg = utf8(JSON.stringify({ t: 'hi', dev: this.store.dev, name: this.store.name, role: this.role, ask }));
    for (const l of only ? [only] : this.links) if (l.up) this.publish(l, `${this.base}/l`, msg, false).catch(() => undefined);
  }

  private async message(l: Link, topic: string, payload: Uint8Array) {
    if (!this.room || topic.indexOf(this.base + '/') !== 0) return;
    const path = topic.slice(this.base.length + 1);
    if (!payload.length) { if (path[0] === 'e') l.seen.delete(path.slice(2)); return; }
    let data: Uint8Array;
    try { data = await unseal(this.room.key, topic, payload); } catch { return; }
    if (!this.on) return;
    if (path[0] === 'p') { await this.gotPhoto(path.slice(2), data); return; }
    let msg: unknown;
    try { msg = JSON.parse(fromUtf8(data)); } catch { return; }
    if (path[0] === 'e') {
      const e = parseEnt(msg);
      if (!e || path !== `e/${keyOf(e.s, e.i)}`) return;
      l.seen.set(keyOf(e.s, e.i), stamp(e));
      const before = this.store.ents.get(keyOf(e.s, e.i));
      const now = this.store.receive(e);
      if (now !== before || stamp(now) !== stamp(e)) this.heal();
      if (!l.synced) this.settle(l);
    } else if (path === 'l') this.live(l, msg as { t: string; dev: string; name: string; role: Role; ask: boolean; photo: string });
  }

  private live(l: Link, m: { t: string; dev: string; name: string; role: Role; ask: boolean; photo: string }) {
    if (!m || typeof m.dev !== 'string' || m.dev === this.store.dev) return;
    if (m.t === 'hi') {
      const known = this.peers.has(m.dev);
      this.peers.set(m.dev, { dev: m.dev, name: String(m.name || '').slice(0, 40), role: m.role === 'tv' ? 'tv' : 'phone', seen: Date.now() });
      if (!known) this.hello(false, l);
      // On a relay that keeps nothing, a newcomer needs the board from someone who has it.
      // Its first question is about the board, the next about the case that turned out to be open.
      if (m.ask && !l.relay.keeps && !l.answer) l.answer = setTimeout(() => {
        l.answer = undefined; l.answered = Date.now();
        if (l.up) { l.seen.clear(); this.reconcile(l); }
      }, Math.max(Math.random() * 400, l.answered + 900 - Date.now()));
      this.tell();
    } else if (m.t === 'need' && typeof m.photo === 'string' && this.store.photos.has(m.photo)) {
      const k = l.relay.url + m.photo;
      if (Date.now() - (this.answered.get(k) || 0) < 8000) return;
      this.answered.set(k, Date.now());
      void this.sendPhoto(l, m.photo);
    }
  }

  // Photos are large, so nobody subscribes to them. A device asks for exactly the ones it lacks.

  private inUse(): string[] { const out: string[] = []; for (const c of this.store.get().cards) if (c.photo && out.indexOf(c.photo) < 0) out.push(c.photo); return out; }

  private follow() {
    for (const l of this.links) if (l.up && l.scope !== (this.store.get().room.current || ROOM)) this.listen(l);
    const use = this.inUse();
    this.wanted.forEach((w, id) => { if (use.indexOf(id) < 0) { clearTimeout(w.timer); this.wanted.delete(id); } });
    for (const id of use) if (!this.store.photos.has(id) && !this.wanted.has(id)) { this.wanted.set(id, { step: 0, timer: undefined }); this.ask(id); }
    for (const l of this.links) if (l.synced) this.photosUp(l);
  }

  private ask(id: string) {
    const w = this.wanted.get(id);
    if (!w || !this.on) return;
    const topic = `${this.base}/p/${id}`;
    const ups = this.links.filter((l) => l.up).sort((a, b) => (a.relay.keeps === b.relay.keeps ? 0 : a.relay.keeps ? -1 : 1));
    const l = ups.length ? ups[w.step % ups.length] : null;
    if (l && l.mq) {
      l.mq.unsubscribe([topic]).catch(() => undefined);
      l.mq.subscribe([topic]).catch(() => undefined);
      // Second round, or a relay that keeps nothing: ask whoever has it to send it again.
      if (w.step >= ups.length || !l.relay.keeps) this.publish(l, `${this.base}/l`, utf8(JSON.stringify({ t: 'need', dev: this.store.dev, photo: id })), false).catch(() => undefined);
      w.step++;
    }
    w.timer = setTimeout(() => this.ask(id), !l ? 1000 : w.step <= ups.length ? 3500 : 10000);
  }

  private async gotPhoto(id: string, data: Uint8Array) {
    const w = this.wanted.get(id);
    if (!w) return;
    clearTimeout(w.timer); this.wanted.delete(id);
    for (const l of this.links) if (l.mq && l.up) l.mq.unsubscribe([`${this.base}/p/${id}`]).catch(() => undefined);
    await this.store.savePhoto(id, data);
  }

  private async sendPhoto(l: Link, id: string) {
    const b = await this.store.photoBytes(id);
    if (b && l.up) await this.publish(l, `${this.base}/p/${id}`, b, true).catch(() => undefined);
  }

  /** Uploads photos taken on this device to every relay that keeps them, once. */
  private busy = new Set<string>();
  private photosUp(l: Link) {
    if (this.role === 'tv' || !l.relay.keeps) return;
    for (const id of this.inUse()) {
      const k = l.relay.url + id;
      if (!this.store.photos.has(id) || id.indexOf(this.store.dev) !== 0 || (this.sent[id] || []).indexOf(l.relay.url) >= 0 || this.busy.has(k)) continue;
      this.busy.add(k);
      void this.store.photoBytes(id).then((b) => { if (!b) throw new Error('gone'); return this.publish(l, `${this.base}/p/${id}`, b, true); }).then(() => {
        this.sent[id] = (this.sent[id] || []).concat(l.relay.url);
        return dbPut('kv', [['sent', this.sent]]);
      }).catch(() => undefined).then(() => { this.busy.delete(k); });
    }
  }

  /** Removes a deleted case from the relays. */
  purge(scope: string) {
    const list = this.store.scope(scope);
    for (const l of this.links) if (l.up) for (const e of list) {
      this.publish(l, `${this.base}/e/${keyOf(e.s, e.i)}`, null, true).catch(() => undefined);
      const p = e.f.photo && e.f.photo[0];
      if (typeof p === 'string' && p) this.publish(l, `${this.base}/p/${p}`, null, true).catch(() => undefined);
    }
  }
}
