// Shared data as small records whose fields each remember when, and on which device, they were
// last changed. Two phones can edit at the same time, offline or not, and end up the same.

export type Value = string | number | boolean | null | string[] | { [k: string]: string | number };
/** value, time of change, device */
export type Field = [Value, number, string];
export interface Ent { i: string; s: string; k: string; f: { [name: string]: Field } }

export const newer = (a: Field, b: Field | undefined): boolean =>
  !b || a[1] > b[1] || (a[1] === b[1] && a[2] > b[2]);

/** The newest of every field. Returns the first record itself when the second adds nothing. */
export function merge(a: Ent | undefined, b: Ent): Ent {
  if (!a) return b;
  let f: Ent['f'] | null = null;
  for (const name of Object.keys(b.f)) if (newer(b.f[name], a.f[name])) { f = f || Object.assign({}, a.f); f[name] = b.f[name]; }
  return f ? { i: a.i, s: a.s, k: a.k, f } : a;
}

/** Equal strings mean equal content. */
export const stamp = (e: Ent): string => Object.keys(e.f).sort().map((n) => n + e.f[n][1].toString(36) + e.f[n][2]).join();

const ID = /^[\w-]{1,40}$/;
const okValue = (v: unknown): v is Value => {
  if (v === null || typeof v === 'boolean') return true;
  if (typeof v === 'number') return isFinite(v);
  if (typeof v === 'string') return v.length <= 8000;
  if (Array.isArray(v)) return v.length <= 200 && v.every((x) => typeof x === 'string' && x.length <= 200);
  return typeof v === 'object' && Object.keys(v as object).length <= 12
    && Object.keys(v as object).every((k) => { const x = (v as Record<string, unknown>)[k]; return typeof x === 'string' ? x.length <= 200 : typeof x === 'number' && isFinite(x); });
};

/** A record from outside (a relay or a backup file), or null when it is not one. */
export function parseEnt(raw: unknown): Ent | null {
  const r = raw as Ent;
  if (!r || typeof r !== 'object' || !ID.test(String(r.i)) || !ID.test(String(r.s)) || !ID.test(String(r.k)) || !r.f || typeof r.f !== 'object') return null;
  const f: Ent['f'] = {};
  for (const n of Object.keys(r.f)) {
    const v = r.f[n];
    if (!/^\w{1,20}$/.test(n) || !Array.isArray(v) || v.length !== 3 || !okValue(v[0]) || typeof v[1] !== 'number' || !isFinite(v[1]) || typeof v[2] !== 'string' || v[2].length > 40) return null;
    f[n] = [v[0], v[1], v[2]];
  }
  return { i: r.i, s: r.s, k: r.k, f };
}

/** Always moves forward, also past changes from a phone whose clock is ahead. */
export class Clock {
  private last = 0;
  see(t: number) { if (t > this.last && t < Date.now() + 864e5) this.last = t; }
  tick(): number { this.last = Math.max(Date.now(), this.last + 1); return this.last; }
}

const ABC = 'abcdefghijkmnpqrstuvwxyz23456789';
/** Random text from letters and digits that are not mistaken for each other. */
export function randomId(n: number, abc = ABC): string {
  const b = crypto.getRandomValues(new Uint8Array(n));
  let s = '';
  for (let i = 0; i < n; i++) s += abc[b[i] % abc.length];
  return s;
}
