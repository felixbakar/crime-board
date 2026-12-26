// The board in memory, saved to IndexedDB on every change. The user interface reads snapshots;
// sync feeds in changes from the other devices.
import { Clock, merge, newer, parseEnt, randomId, type Ent, type Value } from '../core/doc.ts';
import { clueNumbers, gone, toCard, toCase, toHappening, toRoom, toThread, type Card, type Case, type Happening, type Room, type Thread } from '../core/model.ts';
import { clashes, moments, type Clash, type Moment } from '../core/timeline.ts';
import { dbAll, dbDel, dbGet, dbKeys, dbPut } from './db.ts';

export interface Snap {
  ready: boolean; secret: string; name: string; dev: string;
  room: Room; cases: Case[]; current: Case | null;
  cards: Card[]; byId: { [id: string]: Card }; events: Happening[]; threads: Thread[];
  nums: { [id: string]: number }; moments: Moment[]; clashes: Clash[];
}

export const ROOM = 'r';
export const keyOf = (scope: string, id: string): string => scope + '/' + id;
type Patch = { [name: string]: Value };

export class Store {
  ents = new Map<string, Ent>();
  secret = ''; name = ''; dev = ''; ready = false;
  photos = new Set<string>();
  private clock = new Clock();
  private dirty = new Set<string>();
  private saving: Promise<void> | null = null;
  private listeners = new Set<() => void>();
  private snap: Snap | null = null;
  private told = false;
  /** Set by sync: called with every record changed on this device. */
  onLocal: (list: Ent[]) => void = () => undefined;
  /** Called with records from other devices that changed something here. */
  onRemote: (now: Ent, before: Ent | undefined) => void = () => undefined;
  onSaveError: () => void = () => undefined;

  async load(): Promise<void> {
    const [secret, name, dev, ents, photos] = await Promise.all([dbGet<string>('kv', 'secret'), dbGet<string>('kv', 'name'), dbGet<string>('kv', 'dev'), dbAll<Ent>('ents'), dbKeys('photos')]);
    this.secret = secret || ''; this.name = name || '';
    this.dev = dev || randomId(8);
    if (!dev) await dbPut('kv', [['dev', this.dev]]);
    for (const e of ents) { const ok = parseEnt(e); if (ok) this.put(ok); }
    for (const p of photos) this.photos.add(p);
    this.ready = true;
    this.changed();
  }

  subscribe = (f: () => void): (() => void) => { this.listeners.add(f); return () => { this.listeners.delete(f); }; };

  private changed() {
    this.snap = null;
    if (this.told) return;
    this.told = true;
    Promise.resolve().then(() => { this.told = false; this.listeners.forEach((f) => f()); });
  }

  private put(e: Ent) {
    this.ents.set(keyOf(e.s, e.i), e);
    for (const n of Object.keys(e.f)) this.clock.see(e.f[n][1]);
  }

  private save(key: string) {
    this.dirty.add(key);
    if (this.saving) return;
    this.saving = Promise.resolve().then(async () => {
      while (this.dirty.size) {
        const keys = Array.from(this.dirty);
        this.dirty.clear();
        const put: [string, unknown][] = [], del: string[] = [];
        for (const k of keys) { const e = this.ents.get(k); if (e) put.push([k, e]); else del.push(k); }
        if (put.length) await dbPut('ents', put);
        if (del.length) await dbDel('ents', del);
      }
    }).catch(() => this.onSaveError()).then(() => { this.saving = null; });
  }
  /** Resolves when everything has reached the disk. */
  async settled(): Promise<void> { while (this.saving) await this.saving; }

  /** Changes made on this device. Fields that already have the value are left alone. */
  write(changes: { s: string; i: string; k: string; f: Patch }[]) {
    const out: Ent[] = [];
    for (const c of changes) {
      const key = keyOf(c.s, c.i), was = this.ents.get(key);
      const f: Ent['f'] = {};
      for (const n of Object.keys(c.f)) if (!was || !was.f[n] || JSON.stringify(was.f[n][0]) !== JSON.stringify(c.f[n])) f[n] = [c.f[n], this.clock.tick(), this.dev];
      if (was && !Object.keys(f).length) continue;
      const now = merge(was, { i: c.i, s: c.s, k: c.k, f });
      this.ents.set(key, now); this.save(key); out.push(now);
    }
    if (!out.length) return;
    this.changed();
    this.onLocal(out);
  }

  /** A record from another device or a backup. Returns the merged record. */
  receive(e: Ent): Ent {
    const key = keyOf(e.s, e.i), was = this.ents.get(key), now = merge(was, e);
    for (const n of Object.keys(e.f)) this.clock.see(e.f[n][1]);
    if (now !== was) { this.ents.set(key, now); this.save(key); this.changed(); this.onRemote(now, was); }
    return now;
  }

  /** Forgets a scope on this device only. */
  forget(scope: string) {
    for (const [k, e] of Array.from(this.ents)) if (e.s === scope) { this.ents.delete(k); this.save(k); }
    this.changed();
  }

  async setIdentity(p: { secret?: string; name?: string }) {
    if (p.secret !== undefined) this.secret = p.secret;
    if (p.name !== undefined) this.name = p.name;
    await dbPut('kv', [['secret', this.secret], ['name', this.name]]);
    this.changed();
  }

  /** Leaves the board and removes everything from this device. */
  async wipe() {
    await this.settled();
    await Promise.all([dbDel('ents', Array.from(this.ents.keys())), dbDel('photos', Array.from(this.photos)), dbPut('kv', [['secret', ''], ['sent', {}]])]);
    this.ents.clear(); this.photos.clear(); this.secret = '';
    this.changed();
  }

  async photoBytes(id: string): Promise<Uint8Array | null> {
    const b = await dbGet<ArrayBuffer>('photos', id);
    return b ? new Uint8Array(b) : null;
  }
  async savePhoto(id: string, bytes: Uint8Array) {
    await dbPut('photos', [[id, bytes.slice().buffer]]);
    this.photos.add(id);
    this.changed();
  }

  /** Everything of one scope. */
  scope(s: string): Ent[] { const out: Ent[] = []; this.ents.forEach((e) => { if (e.s === s) out.push(e); }); return out; }

  get(): Snap {
    if (this.snap) return this.snap;
    const room = toRoom(this.ents.get(keyOf(ROOM, 'room')));
    const cases = this.scope(ROOM).filter((e) => e.k === 'case' && !gone(e)).map(toCase).sort((a, b) => b.at - a.at);
    const current = cases.filter((c) => c.id === room.current)[0] || null;
    const list = current ? this.scope(current.id).filter((e) => !gone(e)) : [];
    const cards = list.filter((e) => e.k === 'card').map(toCard).sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1));
    const byId: { [id: string]: Card } = {};
    for (const c of cards) byId[c.id] = c;
    const events = list.filter((e) => e.k === 'event').map(toHappening).map((e) => ({ ...e, who: e.who.filter((w) => byId[w]), src: byId[e.src] ? e.src : '' }));
    const threads = list.filter((e) => e.k === 'link').map(toThread).filter((t) => byId[t.a] && byId[t.b]);
    const order = moments(events, cards);
    this.snap = { ready: this.ready, secret: this.secret, name: this.name, dev: this.dev, room, cases, current, cards, byId, events, threads, nums: clueNumbers(cards), moments: order, clashes: clashes(order) };
    return this.snap;
  }
}

/** Whether `f` was changed by someone else than `dev` in this merge. */
export const changedField = (now: Ent, before: Ent | undefined, f: string): boolean => !!now.f[f] && (!before || newer(now.f[f], before.f[f]));

export const store = new Store();
