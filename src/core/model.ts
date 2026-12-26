// What the records mean: cases, cards on the board, events in time, and threads between cards.
import type { Ent, Value } from './doc.ts';

export type Kind = 'victim' | 'suspect' | 'witness' | 'clue' | 'place' | 'note';
export const KINDS: Kind[] = ['victim', 'suspect', 'witness', 'clue', 'place', 'note'];
export const isPerson = (k: Kind) => k === 'victim' || k === 'suspect' || k === 'witness';

export const KIND_NAME: Record<Kind, string> = { victim: 'Offer', suspect: 'Misstänkt', witness: 'Vittne', clue: 'Ledtråd', place: 'Plats', note: 'Anteckning' };
export const KIND_PLURAL: Record<Kind, string> = { victim: 'Offer', suspect: 'Misstänkta', witness: 'Vittnen', clue: 'Ledtrådar', place: 'Platser', note: 'Anteckningar' };

export type Status = '' | 'main' | 'cleared' | 'killer';
/** Where the square on the board is cut from the whole photo, as parts of its width and height. */
export interface Crop { x: number; y: number; w: number; h: number }

export interface Card {
  id: string; kind: Kind; name: string; role: string; desc: string; motive: string; alibi: string; cause: string; place: string;
  day: number; t: number | null; status: Status; photo: string; crop: Crop | null; x: number; y: number; num: number; by: string; at: number;
}
export interface Happening { id: string; day: number; t: number | null; t2: number | null; text: string; who: string[]; place: string; src: string; at: number }
export type Colour = 'red' | 'white' | 'yellow' | 'blue';
export const COLOURS: Colour[] = ['red', 'white', 'yellow', 'blue'];
export interface Thread { id: string; a: string; b: string; label: string; colour: Colour; at: number }
export interface Case { id: string; name: string; at: number }
export type TvMode = 'board' | 'suspects' | 'time';
export interface Room { current: string; mode: TvMode; focus: string; reveal: string }

const raw = (e: Ent, n: string): Value | undefined => (e.f[n] ? e.f[n][0] : undefined);
const text = (e: Ent, n: string): string => { const v = raw(e, n); return typeof v === 'string' ? v : ''; };
const num = (e: Ent, n: string, d: number): number => { const v = raw(e, n); return typeof v === 'number' ? v : d; };
const maybe = (e: Ent, n: string): number | null => { const v = raw(e, n); return typeof v === 'number' ? v : null; };
const oneOf = <T extends string>(v: string, list: readonly T[], d: T): T => (list.indexOf(v as T) >= 0 ? (v as T) : d);

export const gone = (e: Ent): boolean => raw(e, 'del') === true;

export function toCard(e: Ent): Card {
  const c = raw(e, 'crop') as Partial<Crop> | undefined;
  const crop = c && typeof c === 'object' && [c.x, c.y, c.w, c.h].every((v) => typeof v === 'number') && c.w! > 0 && c.h! > 0 ? (c as Crop) : null;
  return {
    id: e.i, kind: oneOf(text(e, 'kind'), KINDS, 'note'), name: text(e, 'name'), role: text(e, 'role'), desc: text(e, 'desc'), motive: text(e, 'motive'), alibi: text(e, 'alibi'),
    cause: text(e, 'cause'), place: text(e, 'place'), day: num(e, 'day', 1), t: maybe(e, 't'), status: oneOf(text(e, 'status'), ['', 'main', 'cleared', 'killer'] as const, ''),
    photo: text(e, 'photo'), crop, x: num(e, 'x', 0), y: num(e, 'y', 0), num: num(e, 'num', 0), by: text(e, 'by'), at: num(e, 'at', 0),
  };
}
export function toHappening(e: Ent): Happening {
  const who = raw(e, 'who');
  return { id: e.i, day: num(e, 'day', 1), t: maybe(e, 't'), t2: maybe(e, 't2'), text: text(e, 'text'), who: Array.isArray(who) ? who : [], place: text(e, 'place'), src: text(e, 'src'), at: num(e, 'at', 0) };
}
export const toThread = (e: Ent): Thread => ({ id: e.i, a: text(e, 'a'), b: text(e, 'b'), label: text(e, 'label'), colour: oneOf(text(e, 'colour'), COLOURS, 'red'), at: num(e, 'at', 0) });
export const toCase = (e: Ent): Case => ({ id: e.i, name: text(e, 'name'), at: num(e, 'at', 0) });
export const toRoom = (e: Ent | undefined): Room => e
  ? { current: text(e, 'current'), mode: oneOf(text(e, 'mode'), ['board', 'suspects', 'time'] as const, 'board'), focus: text(e, 'focus'), reveal: text(e, 'reveal') }
  : { current: '', mode: 'board', focus: '', reveal: '' };

/** The same two cards always give the same id, so both phones drawing the same thread makes one. */
export const threadId = (a: string, b: string): string => 't-' + (a < b ? a + '-' + b : b + '-' + a);

/** Clue numbers as on the yellow markers. Two phones may pick the same one; the later clue moves on. */
export function clueNumbers(cards: Card[]): { [id: string]: number } {
  const out: { [id: string]: number } = {}, used: { [n: number]: boolean } = {};
  for (const c of cards.filter((x) => x.kind === 'clue').sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1))) {
    let n = Math.max(1, c.num);
    while (used[n]) n++;
    used[n] = true; out[c.id] = n;
  }
  return out;
}

export const cardTitle = (c: Card): string => c.name || (c.kind === 'note' ? c.desc.split('\n')[0].slice(0, 60) : '') || (c.kind === 'victim' ? 'Okänt offer' : c.kind === 'suspect' || c.kind === 'witness' ? 'Okänd person' : KIND_NAME[c.kind]);
