// IndexedDB with a fallback to memory, for browsers (some tvs) that have none or refuse it.
const NAME = 'crime-board';
const VERSION = 1;
export type Table = 'kv' | 'ents' | 'photos';

let opening: Promise<IDBDatabase | null> | null = null;
const memory: { [t in Table]: Map<string, unknown> } = { kv: new Map(), ents: new Map(), photos: new Map() };

function open(): Promise<IDBDatabase | null> {
  if (!opening) opening = new Promise((done) => {
    try {
      const q = indexedDB.open(NAME, VERSION);
      q.onupgradeneeded = () => { for (const t of ['kv', 'ents', 'photos']) if (!q.result.objectStoreNames.contains(t)) q.result.createObjectStore(t); };
      q.onsuccess = () => { q.result.onversionchange = () => { q.result.close(); opening = null; }; done(q.result); };
      q.onerror = () => done(null);
      q.onblocked = () => done(null);
    } catch { done(null); }
  });
  return opening;
}

async function run<T>(t: Table, mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest | null, fallback: () => T): Promise<T> {
  const db = await open();
  if (!db) return fallback();
  return new Promise<T>((ok, no) => {
    let q: IDBRequest | null;
    const tx = db.transaction(t, mode);
    try { q = work(tx.objectStore(t)); } catch (e) { no(e); return; }
    tx.oncomplete = () => ok((q ? q.result : undefined) as T);
    tx.onerror = tx.onabort = () => no(tx.error || new Error('storage'));
  });
}

export const dbGet = <T>(t: Table, key: string): Promise<T | undefined> => run<T | undefined>(t, 'readonly', (s) => s.get(key), () => memory[t].get(key) as T | undefined);
export const dbAll = <T>(t: Table): Promise<T[]> => run<T[]>(t, 'readonly', (s) => s.getAll(), () => Array.from(memory[t].values()) as T[]);
export const dbKeys = (t: Table): Promise<string[]> => run<string[]>(t, 'readonly', (s) => s.getAllKeys(), () => Array.from(memory[t].keys()));
export const dbPut = (t: Table, items: [string, unknown][]): Promise<void> => run<void>(t, 'readwrite', (s) => { for (const [k, v] of items) s.put(v, k); return null; }, () => { for (const [k, v] of items) memory[t].set(k, v); });
export const dbDel = (t: Table, keys: string[]): Promise<void> => run<void>(t, 'readwrite', (s) => { for (const k of keys) s.delete(k); return null; }, () => { for (const k of keys) memory[t].delete(k); });
