// Turning camera pictures into something small enough to send, and into thumbnails so that a tv
// with little memory never has to hold thirty full pictures at once.
import type { Crop } from '../core/model.ts';
import { randomId } from '../core/doc.ts';
import type { Store } from './store.ts';

const MAX_SIDE = 1600;
const MAX_BYTES = 230000;

const image = (url: string): Promise<HTMLImageElement> => new Promise((ok, no) => {
  const i = new Image();
  i.onload = () => ok(i);
  i.onerror = () => no(new Error('not an image'));
  i.src = url;
});
const jpeg = (c: HTMLCanvasElement, q: number): Promise<Blob> => new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('canvas'))), 'image/jpeg', q));
export const toBytes = (b: Blob): Promise<Uint8Array> => new Promise((ok, no) => {
  const r = new FileReader();
  r.onload = () => ok(new Uint8Array(r.result as ArrayBuffer));
  r.onerror = () => no(r.error);
  r.readAsArrayBuffer(b);
});

function draw(img: HTMLImageElement, w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h));
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, 0, 0, c.width, c.height);
  return c;
}

/** Shrinks a picture file until it is quick to send. */
export async function shrink(file: Blob): Promise<{ bytes: Uint8Array; width: number; height: number }> {
  const url = URL.createObjectURL(file);
  try {
    const img = await image(url);
    let k = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    for (;;) {
      const c = draw(img, img.naturalWidth * k, img.naturalHeight * k);
      for (const q of [0.82, 0.72, 0.6, 0.5]) {
        const b = await jpeg(c, q);
        if (b.size <= MAX_BYTES || (q === 0.5 && k < 0.1)) return { bytes: await toBytes(b), width: c.width, height: c.height };
      }
      k *= 0.8;
    }
  } finally { URL.revokeObjectURL(url); }
}

export const newPhotoId = (dev: string): string => dev + '-' + randomId(10);

const urls = new Map<string, Promise<string | null>>();
/** The whole photo as a URL for an image element. */
export function photoUrl(store: Store, id: string): Promise<string | null> {
  let p = urls.get(id);
  if (!p) {
    p = store.photoBytes(id).then((b) => { if (!b) { urls.delete(id); return null; } return URL.createObjectURL(new Blob([b as Uint8Array<ArrayBuffer>], { type: 'image/jpeg' })); }).catch(() => { urls.delete(id); return null; });
    urls.set(id, p);
  }
  return p;
}

const thumbs = new Map<string, Promise<string | null>>();
let line: Promise<unknown> = Promise.resolve();
/** The cut-out for the board. Made one at a time, so a slow tv keeps responding. */
export function thumbUrl(store: Store, id: string, crop: Crop | null, w: number, h: number): Promise<string | null> {
  const key = [id, crop ? [crop.x, crop.y, crop.w, crop.h].map((v) => v.toFixed(4)).join('_') : '', w, h].join('/');
  let p = thumbs.get(key);
  if (!p) {
    const made = line.then(async () => {
      const url = await photoUrl(store, id);
      if (!url) { thumbs.delete(key); return null; }
      const img = await image(url), W = img.naturalWidth, H = img.naturalHeight;
      const src = crop ? { x: crop.x * W, y: crop.y * H, w: crop.w * W, h: crop.h * H } : cover(W, H, w / h);
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      const g = c.getContext('2d')!;
      g.imageSmoothingQuality = 'high';
      g.drawImage(img, src.x, src.y, src.w, src.h, 0, 0, w, h);
      return URL.createObjectURL(await jpeg(c, 0.85));
    }).catch(() => { thumbs.delete(key); return null; });
    line = made;
    p = made;
    thumbs.set(key, p);
  }
  return p;
}
/** The largest part with the right shape, a little above the middle, where faces are. */
export function cover(W: number, H: number, ratio: number): { x: number; y: number; w: number; h: number } {
  if (W / H > ratio) { const w = H * ratio; return { x: (W - w) / 2, y: 0, w, h: H }; }
  const h = W / ratio;
  return { x: 0, y: (H - h) * 0.35, w: W, h };
}
