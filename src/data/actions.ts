// Everything a person can do to the board.
import { arrange, freeSpot } from '../core/layout.ts';
import { randomId, type Value } from '../core/doc.ts';
import { clueNumbers, threadId, type Card, type Colour, type Happening, type Kind, type TvMode } from '../core/model.ts';
import { ROOM, store } from './store.ts';
import type { Sync } from './sync.ts';

type Fields = { [name: string]: Value };
const scope = (): string => store.get().room.current;
const put = (i: string, k: string, f: Fields, s = scope()) => store.write([{ s, i, k, f }]);
export const room = (f: Fields) => store.write([{ s: ROOM, i: 'room', k: 'room', f }]);

export function newCase(name: string): string {
  const id = 'c' + randomId(8);
  store.write([
    { s: ROOM, i: id, k: 'case', f: { name: name.trim(), at: Date.now(), del: false } },
    { s: ROOM, i: 'room', k: 'room', f: { current: id, mode: 'board', focus: '', reveal: '' } },
  ]);
  return id;
}
export const openCase = (id: string) => room({ current: id, mode: 'board', focus: '', reveal: '' });
export const renameCase = (id: string, name: string) => put(id, 'case', { name: name.trim() }, ROOM);
export function deleteCase(id: string, sync: Sync) {
  sync.purge(id);
  put(id, 'case', { del: true }, ROOM);
  store.forget(id);
  if (scope() === id) { const next = store.get().cases[0]; room({ current: next ? next.id : '', focus: '', reveal: '' }); }
}

export function addCard(kind: Kind, f: Fields): string {
  const s = store.get(), id = randomId(10), p = freeSpot(kind, s.cards);
  const nums = clueNumbers(s.cards);
  const num = kind === 'clue' ? Math.max(0, ...Object.keys(nums).map((k) => nums[k])) + 1 : 0;
  put(id, 'card', { ...f, kind, x: p.x, y: p.y, num, by: s.name, at: Date.now(), del: false });
  return id;
}
export function editCard(id: string, f: Fields) {
  const s = store.get(), c = s.byId[id];
  if (c && f.kind === 'clue' && c.kind !== 'clue' && !c.num) f = { ...f, num: Math.max(0, ...Object.keys(s.nums).map((k) => s.nums[k])) + 1 };
  put(id, 'card', f);
}
/** Returns a function that brings the card back. */
export function removeCard(id: string): () => void {
  const s = scope();
  put(id, 'card', { del: true });
  if (store.get().room.focus === id) room({ focus: '' });
  return () => put(id, 'card', { del: false }, s);
}
export const moveCard = (id: string, x: number, y: number) => put(id, 'card', { x: Math.round(x), y: Math.round(y) });
/** Returns a function that puts every card back where it was. */
export function tidy(): () => void {
  const s = store.get(), at = scope(), pos = arrange(s.cards, s.threads);
  const move = (where: (c: Card) => { x: number; y: number }) => store.write(s.cards.map((c) => ({ s: at, i: c.id, k: 'card', f: { x: where(c).x, y: where(c).y } })));
  move((c) => pos[c.id]);
  return () => move((c) => c);
}

export function addThread(a: string, b: string, label = '', colour: Colour = 'red'): string {
  const id = threadId(a, b);
  put(id, 'link', { a: a < b ? a : b, b: a < b ? b : a, label, colour, at: Date.now(), del: false });
  return id;
}
export const editThread = (id: string, f: Fields) => put(id, 'link', f);
export function removeThread(id: string): () => void {
  const s = scope();
  put(id, 'link', { del: true });
  return () => put(id, 'link', { del: false }, s);
}

export function saveEvent(id: string | null, f: Omit<Happening, 'id' | 'at'>): string {
  const i = id || randomId(10);
  put(i, 'event', { day: f.day, t: f.t, t2: f.t2, text: f.text, who: f.who, place: f.place, src: f.src, ...(id ? {} : { at: Date.now(), del: false }) });
  return i;
}
export function removeEvent(id: string): () => void {
  const s = scope();
  put(id, 'event', { del: true });
  return () => put(id, 'event', { del: false }, s);
}

export const tvMode = (mode: TvMode) => room({ mode, focus: '', reveal: '' });
export const tvFocus = (id: string) => room({ focus: id, reveal: '' });

/** Points out the killer, and shows it on the tv. Only one card can have that mark. */
export function accuse(id: string) {
  const s = store.get(), at = scope();
  store.write(s.cards.filter((c) => c.status === 'killer' || c.id === id).map((c) => ({ s: at, i: c.id, k: 'card', f: { status: c.id === id ? 'killer' : '' } })));
  room({ reveal: id, focus: '' });
}
