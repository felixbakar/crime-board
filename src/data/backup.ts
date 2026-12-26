// A file with every case and photo on this phone, and back again. Restoring merges: the newest
// change of every field wins, so an old backup never overwrites later work.
import { parseEnt, type Ent } from '../core/doc.ts';
import type { Store } from './store.ts';

interface File1 { app: 'crime-board'; format: 1; saved: string; ents: Ent[]; photos: { [id: string]: string } }

const b64 = (b: Uint8Array): string => { let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = (s: string): Uint8Array => { const t = atob(s), b = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) b[i] = t.charCodeAt(i); return b; };

export async function makeBackup(store: Store): Promise<Blob> {
  const photos: File1['photos'] = {};
  for (const id of Array.from(store.photos)) { const b = await store.photoBytes(id); if (b) photos[id] = b64(b); }
  const file: File1 = { app: 'crime-board', format: 1, saved: new Date().toISOString(), ents: Array.from(store.ents.values()), photos };
  return new Blob([JSON.stringify(file)], { type: 'application/json' });
}

/** Returns how many records the file held, or throws when it is not a backup. */
export async function restoreBackup(store: Store, text: string): Promise<number> {
  const f = JSON.parse(text) as File1;
  if (!f || f.app !== 'crime-board' || f.format !== 1 || !Array.isArray(f.ents)) throw new Error('not a backup');
  const ents = f.ents.map(parseEnt);
  if (ents.some((e) => !e)) throw new Error('damaged backup');
  for (const id of Object.keys(f.photos || {})) if (/^[\w-]{1,40}$/.test(id) && !store.photos.has(id)) await store.savePhoto(id, unb64(f.photos[id]));
  for (const e of ents) store.receive(e!);
  await store.settled();
  return ents.length;
}
