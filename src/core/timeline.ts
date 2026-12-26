// Times: reading and writing them, putting events in order, and finding statements that cannot
// both be true.
import type { Card, Happening } from './model.ts';
import { cardTitle } from './model.ts';

/** Minutes after midnight as 21:05. */
export const clock = (t: number): string => { const h = Math.floor(t / 60) % 24, m = t % 60; return (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m; };
/** Accepts 21:05, 21.05, 2105, 905 and 9. */
export function parseClock(s: string): number | null {
  const m = /^\s*(\d{1,2})(?:[:.\s]?(\d{2}))?\s*$/.exec(s);
  if (!m) return null;
  const h = +m[1], n = m[2] ? +m[2] : 0;
  return h < 24 && n < 60 ? h * 60 + n : null;
}

export interface Moment { id: string; day: number; t: number | null; t2: number | null; text: string; who: string[]; place: string; src: string; at: number; death: boolean }

/** Everything with a time, deaths included, in order. Events without a time come last in their day. */
export function moments(events: Happening[], cards: Card[]): Moment[] {
  const out: Moment[] = events.map((e) => ({ id: e.id, day: e.day, t: e.t, t2: e.t2, text: e.text, who: e.who, place: e.place, src: e.src, at: e.at, death: false }));
  for (const c of cards) if (c.kind === 'victim' && c.t !== null) out.push({ id: c.id, day: c.day, t: c.t, t2: null, text: cardTitle(c) + ' dör', who: [c.id], place: c.place, src: '', at: c.at, death: true });
  return out.sort((a, b) => a.day - b.day || (a.t === null ? 9999 : a.t) - (b.t === null ? 9999 : b.t) || a.at - b.at);
}

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
const end = (m: Moment) => (m.t2 !== null && m.t2 > m.t! ? m.t2 : m.t!);

export interface Clash { person: string; a: Moment; b: Moment }
/** The same person in two places at once. A shared end point (leaves at ten, arrives at ten) is fine. */
export function clashes(list: Moment[]): Clash[] {
  const out: Clash[] = [];
  const timed = list.filter((m) => m.t !== null && norm(m.place));
  for (let i = 0; i < timed.length; i++) for (let j = i + 1; j < timed.length; j++) {
    const a = timed[i], b = timed[j];
    if (a.day !== b.day || norm(a.place) === norm(b.place)) continue;
    const from = Math.max(a.t!, b.t!);
    if (!(a.t === b.t || (from < end(a) && from < end(b)) || (end(b) === b.t && from < end(a)) || (end(a) === a.t && from < end(b)))) continue;
    for (const p of a.who) if (b.who.indexOf(p) >= 0) out.push({ person: p, a, b });
  }
  return out;
}

export interface Span { from: number; to: number; step: number }
/** Whole hours that hold every time of one day, with a tick distance that gives a readable scale. */
export function span(list: Moment[]): Span | null {
  let lo = Infinity, hi = -Infinity;
  for (const m of list) if (m.t !== null) { lo = Math.min(lo, m.t); hi = Math.max(hi, end(m)); }
  if (lo === Infinity) return null;
  let from = Math.floor(lo / 60) * 60, to = Math.ceil((hi + 1) / 60) * 60;
  if (to - from < 120) { if (to < 1440) to += 60; else from -= 60; }
  const hours = (to - from) / 60;
  return { from, to, step: hours <= 3 ? 30 : hours <= 9 ? 60 : hours <= 14 ? 120 : 180 };
}
