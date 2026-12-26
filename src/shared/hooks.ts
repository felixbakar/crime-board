import { useEffect, useState, useSyncExternalStore } from 'react';
import type { Crop } from '../core/model.ts';
import { photoUrl, thumbUrl } from '../data/photos.ts';
import { store, type Snap } from '../data/store.ts';
import type { Sync, SyncState } from '../data/sync.ts';

export const useSnap = (): Snap => useSyncExternalStore(store.subscribe, () => store.get());
export const useSyncState = (s: Sync): SyncState => useSyncExternalStore(s.subscribe, s.get);

/** The URL of a cut-out photo, or null until it is here. */
export function useThumb(id: string, crop: Crop | null, w: number, h: number): string | null {
  const [url, set] = useState<string | null>(null);
  const has = store.photos.has(id);
  const key = crop ? `${crop.x},${crop.y},${crop.w},${crop.h}` : '';
  useEffect(() => {
    let on = true;
    if (!id || !has) { set(null); return; }
    void thumbUrl(store, id, crop, w, h).then((u) => { if (on) set(u); });
    return () => { on = false; };
  }, [id, has, key, w, h]);
  return url;
}
export function usePhoto(id: string): string | null {
  const [url, set] = useState<string | null>(null);
  const has = store.photos.has(id);
  useEffect(() => {
    let on = true;
    if (!id || !has) { set(null); return; }
    void photoUrl(store, id).then((u) => { if (on) set(u); });
    return () => { on = false; };
  }, [id, has]);
  return url;
}
