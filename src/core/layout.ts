// Where cards go on the board. A new card gets a free place near the others of its kind, and
// nothing that already hangs there moves.
import type { Card, Kind, Thread } from './model.ts';

export const CARD_W = 240;
export const CARD_H = 300;
export const CELL_W = 332;
export const CELL_H = 362;
/** The board is shown on a tv above a time strip, so it grows more to the sides than up and down. */
const WIDE = 2.1;

export interface Pt { x: number; y: number }

/** How well a place suits a kind: the victim in the middle, suspects around, clues below, places above. */
function cost(kind: Kind, p: Pt): number {
  const dx = p.x / CELL_W, dy = p.y / CELL_H;
  const far = Math.sqrt((dx / WIDE) * (dx / WIDE) + dy * dy);
  switch (kind) {
    case 'victim': return far;
    case 'suspect': return far + Math.abs(dy) * 0.25 + (dx > 0 ? 0.01 : 0);
    case 'witness': return far + Math.max(0, 0.9 - dx / WIDE) * 0.35;
    case 'clue': return far + Math.max(0, 1 - dy) * 0.45;
    case 'place': return far + Math.max(0, 1 + dy) * 0.45;
    case 'note': return far + Math.max(0, 0.9 + dx / WIDE) * 0.35;
  }
}

const taken = (p: Pt, used: Pt[]) => used.some((u) => Math.abs(u.x - p.x) < CARD_W + 16 && Math.abs(u.y - p.y) < CARD_H + 16);

export function freeSpot(kind: Kind, used: Pt[]): Pt {
  for (let r = 3; ; r += 2) {
    let best: Pt | null = null, low = Infinity;
    for (let j = -r; j <= r; j++) for (let i = -r * 2; i <= r * 2; i++) {
      const p = { x: i * CELL_W, y: j * CELL_H };
      const c = cost(kind, p);
      if (c < low && !taken(p, used)) { low = c; best = p; }
    }
    if (best) return best;
  }
}

const ORDER: Kind[] = ['victim', 'suspect', 'witness', 'clue', 'place', 'note'];

/** Tidies the whole board into rows. Cards with threads between them end up closer. */
export function arrange(cards: Card[], threads: Thread[]): { [id: string]: Pt } {
  const n = cards.length;
  const rows = n <= 4 ? 1 : n <= 12 ? 2 : n <= 27 ? 3 : 4;
  const cols = Math.max(1, Math.ceil(n / rows));
  const slots: Pt[] = [];
  for (let j = 0; j < rows; j++) {
    const inRow = j === rows - 1 ? n - cols * (rows - 1) : cols;
    for (let i = 0; i < inRow; i++) slots.push({ x: (i - (inRow - 1) / 2) * CELL_W, y: (j - (rows - 1) / 2) * CELL_H });
  }
  const pos: { [id: string]: Pt } = {};
  const sorted = cards.slice().sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || a.at - b.at);
  const free = slots.slice();
  for (const c of sorted) {
    let k = 0;
    for (let i = 1; i < free.length; i++) if (cost(c.kind, free[i]) < cost(c.kind, free[k]) - 1e-9) k = i;
    pos[c.id] = free.splice(k, 1)[0];
  }
  const live = threads.filter((t) => pos[t.a] && pos[t.b]);
  const len = (a: Pt, b: Pt) => Math.sqrt((a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y)) / CELL_W;
  const total = (ids: string[]) => {
    let s = 0;
    for (const t of live) if (ids.indexOf(t.a) >= 0 || ids.indexOf(t.b) >= 0) s += len(pos[t.a], pos[t.b]);
    return s;
  };
  // Swap pairs as long as it shortens the threads, but keep each kind roughly in its own area.
  for (let round = 0; round < 6; round++) {
    let better = false;
    for (let i = 0; i < sorted.length; i++) for (let j = i + 1; j < sorted.length; j++) {
      const a = sorted[i], b = sorted[j];
      if (a.kind === 'victim' || b.kind === 'victim') continue;
      const w = a.kind === b.kind ? 0 : 1.4;
      const before = total([a.id, b.id]) + w * (cost(a.kind, pos[a.id]) + cost(b.kind, pos[b.id]));
      const pa = pos[a.id], pb = pos[b.id];
      pos[a.id] = pb; pos[b.id] = pa;
      const after = total([a.id, b.id]) + w * (cost(a.kind, pb) + cost(b.kind, pa));
      if (after < before - 1e-6) better = true; else { pos[a.id] = pa; pos[b.id] = pb; }
    }
    if (!better) break;
  }
  return pos;
}

export interface Box { x: number; y: number; w: number; h: number }
/** The area that holds every card, with room for pins. */
export function bounds(list: Pt[], pad = 28): Box {
  if (!list.length) return { x: -CARD_W / 2, y: -CARD_H / 2, w: CARD_W, h: CARD_H };
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of list) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
  return { x: x0 - CARD_W / 2 - pad, y: y0 - CARD_H / 2 - pad, w: x1 - x0 + CARD_W + pad * 2, h: y1 - y0 + CARD_H + pad * 2 };
}

/** The pin sits at the top edge of the card. */
export const pin = (p: Pt): Pt => ({ x: p.x, y: p.y - CARD_H / 2 + 4 });

export interface Curve { d: string; from: Pt; to: Pt; mid: Pt }

/** Threads aim for the photo, not for the name below it. */
const AIM = 46;
/** Where a thread towards `to` leaves the edge of a card. */
function edge(card: Pt, to: Pt): Pt {
  const cx = card.x, cy = card.y - AIM, dx = to.x - cx, dy = to.y - cy;
  if (!dx && !dy) return { x: cx, y: cy };
  const up = CARD_H / 2 - AIM - 7, down = CARD_H / 2 + AIM - 7, side = CARD_W / 2 - 7;
  const k = Math.min(dx ? side / Math.abs(dx) : Infinity, dy < 0 ? up / -dy : dy > 0 ? down / dy : Infinity);
  return { x: cx + dx * k, y: cy + dy * k };
}
const over = (p: Pt, c: Pt, pad: number) => Math.abs(p.x - c.x) < CARD_W / 2 + pad && Math.abs(p.y - c.y) < CARD_H / 2 + pad;

/** A thread between two cards, bent around the ones in between, and a place for its label. */
export function curve(a: Pt, b: Pt, cards: Pt[], labels: Pt[] = []): Curve {
  const dx = b.x - a.x, dy = b.y - a.y, dist = Math.sqrt(dx * dx + dy * dy) || 1;
  const others = cards.filter((c) => c !== a && c !== b);
  // Outside the board there is a title above and a time strip below.
  let top = Infinity, bottom = -Infinity;
  for (const c of cards) { top = Math.min(top, c.y - CARD_H / 2 - 30); bottom = Math.max(bottom, c.y + CARD_H / 2 + 30); }
  let best: { p: Pt; q: Pt; c: Pt } | null = null, low = Infinity;
  for (const off of [0.05 * dist, 110, -110, 200, -200, 290, -290, 400, -400]) {
    if (Math.abs(off) > 60 && Math.abs(off) > dist * 0.75) continue;
    const c = { x: (a.x + b.x) / 2 - (dy / dist) * off * 2, y: (a.y + b.y) / 2 - AIM + (dx / dist) * off * 2 };
    // A hanging thread sags down, whichever card comes first.
    if (off === 0.05 * dist && dx < 0) { c.x += (dy / dist) * off * 4; c.y -= (dx / dist) * off * 4; }
    const p = edge(a, c), q = edge(b, c);
    let hits = 0;
    for (let i = 1; i < 20; i++) { const m = point(p, c, q, i / 20); if (m.y < top || m.y > bottom) hits += 3; for (const o of others) if (over(m, o, 8)) { hits++; break; } }
    const cost = hits * 300 + Math.abs(off);
    if (cost < low) { low = cost; best = { p, q, c }; }
  }
  const { p, q, c } = best!;
  let mid = point(p, c, q, 0.5), most = -Infinity;
  for (const t of [0.5, 0.44, 0.56, 0.38, 0.62, 0.3, 0.7, 0.2, 0.8]) {
    const m = point(p, c, q, t);
    let room = Infinity;
    for (const k of cards) room = Math.min(room, Math.max(Math.abs(k.x - m.x) - CARD_W / 2, Math.abs(k.y - m.y) - CARD_H / 2));
    // Labels already placed count for more than a card, since text on text cannot be read.
    for (const l of labels) if (Math.abs(l.x - m.x) < 145 && Math.abs(l.y - m.y) < 62) room -= 400;
    if (room > 30) { mid = m; break; }
    if (room > most + 4) { most = room; mid = m; }
  }
  return { d: `M${r(p.x)} ${r(p.y)}Q${r(c.x)} ${r(c.y)} ${r(q.x)} ${r(q.y)}`, from: p, to: q, mid };
}
const point = (p: Pt, c: Pt, q: Pt, t: number): Pt => ({ x: (1 - t) * (1 - t) * p.x + 2 * t * (1 - t) * c.x + t * t * q.x, y: (1 - t) * (1 - t) * p.y + 2 * t * (1 - t) * c.y + t * t * q.y });
const r = (v: number) => Math.round(v * 10) / 10;
