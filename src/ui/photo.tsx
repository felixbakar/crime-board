// Taking a photo, choosing which part shows on the board, and looking at the whole picture.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Crop } from '../core/model.ts';
import { cover, newPhotoId, shrink } from '../data/photos.ts';
import { store } from '../data/store.ts';
import { usePhoto } from '../shared/hooks.ts';
import { Icon } from './icons.tsx';
import { Sheet, toast } from './shell.tsx';

const RATIO = 220 / 184;

export function PhotoField({ photo, crop, onChange }: { photo: string; crop: Crop | null; onChange: (photo: string, crop: Crop | null) => void }): ReactNode {
  const [busy, setBusy] = useState(false);
  const pick = async (e: { target: HTMLInputElement }) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true);
    try {
      const p = await shrink(file), id = newPhotoId(store.dev), c = cover(p.width, p.height, RATIO);
      await store.savePhoto(id, p.bytes);
      onChange(id, { x: c.x / p.width, y: c.y / p.height, w: c.w / p.width, h: c.h / p.height });
    } catch { toast('Bilden gick inte att läsa. Prova en annan bild.'); }
    setBusy(false);
  };
  return <div className="photofield">
    {photo && <Cropper photo={photo} crop={crop} onChange={(c) => onChange(photo, c)} />}
    <div className="row">
      <label className={'btn' + (photo ? ' quiet' : '')}><Icon n="camera" /><span>{busy ? 'Läser in bilden' : photo ? 'Byt foto' : 'Ta foto eller välj bild'}</span><input type="file" accept="image/*" onChange={pick} disabled={busy} /></label>
      {photo && <button type="button" className="btn quiet" onClick={() => onChange('', null)}>Ta bort fotot</button>}
    </div>
  </div>;
}

/** Drag and pinch the photo inside the frame. Works on parts of the image, not on pixels. */
function Cropper({ photo, crop, onChange }: { photo: string; crop: Crop | null; onChange: (c: Crop) => void }): ReactNode {
  const url = usePhoto(photo);
  const box = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const now = useRef<Crop | null>(crop);
  const [, redraw] = useState(0);
  const touches = useRef(new Map<number, { x: number; y: number }>());
  useEffect(() => { now.current = crop; redraw((n) => n + 1); }, [crop]);
  if (!url) return <div className="crop" />;

  const shape = size ? size.w / size.h : 1;
  const widest = Math.min(1, RATIO / shape);
  const fix = (c: Crop): Crop => {
    const w = Math.max(widest / 6, Math.min(widest, c.w)), h = (w * shape) / RATIO;
    return { w, h, x: Math.max(0, Math.min(1 - w, c.x)), y: Math.max(0, Math.min(1 - h, c.y)) };
  };
  const set = (c: Crop) => { now.current = fix(c); redraw((n) => n + 1); };
  const zoom = (k: number) => { const c = now.current!; const w = c.w / k, h = c.h / k; set({ x: c.x + (c.w - w) / 2, y: c.y + (c.h - h) / 2, w, h }); };
  const done = () => { if (now.current) onChange(now.current); };
  const c = now.current;
  const move = (e: PointerEvent) => {
    const t = touches.current, was = t.get(e.pointerId);
    if (!was || !now.current || !box.current) return;
    const b = box.current.getBoundingClientRect(), cur = now.current;
    if (t.size === 1) set({ ...cur, x: cur.x - ((e.clientX - was.x) / b.width) * cur.w, y: cur.y - ((e.clientY - was.y) / b.height) * cur.h });
    else {
      const other = Array.from(t.entries()).filter(([id]) => id !== e.pointerId)[0][1];
      const a = Math.hypot(was.x - other.x, was.y - other.y), z = Math.hypot(e.clientX - other.x, e.clientY - other.y);
      if (a > 0) zoom(z / a);
    }
    t.set(e.pointerId, { x: e.clientX, y: e.clientY });
  };
  const up = (e: PointerEvent) => { touches.current.delete(e.pointerId); if (!touches.current.size) done(); };
  return <div className="cropwrap">
    <div className="crop" ref={box} onPointerDown={(e: PointerEvent) => { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY }); }} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      <img src={url} alt="Fotot som syns på tavlan" draggable={false} onLoad={(e: { currentTarget: HTMLImageElement }) => {
        const i = e.currentTarget, s = { w: i.naturalWidth, h: i.naturalHeight };
        setSize(s);
        if (!now.current) { const v = cover(s.w, s.h, RATIO); now.current = { x: v.x / s.w, y: v.y / s.h, w: v.w / s.w, h: v.h / s.h }; }
      }} style={c ? { width: 100 / c.w + '%', left: (-c.x / c.w) * 100 + '%', top: (-c.y / c.h) * 100 + '%' } : undefined} />
    </div>
    <label className="zoom"><span>Zooma</span><input type="range" min="1" max="6" step="0.05" value={c ? widest / c.w : 1} onChange={(e: { target: HTMLInputElement }) => { const cur = now.current!; zoom(+e.target.value / (widest / cur.w)); }} onPointerUp={done} onKeyUp={done} /></label>
  </div>;
}

export function PhotoView({ photo, title, onClose }: { photo: string; title: string; onClose: () => void }): ReactNode {
  const url = usePhoto(photo);
  const [big, setBig] = useState(false);
  return <Sheet title={title} onClose={onClose} tall>
    <div className={'fullphoto' + (big ? ' big' : '')}>{url ? <button onClick={() => setBig(!big)} aria-label={big ? 'Visa hela fotot' : 'Förstora'}><img src={url} alt="" /></button> : <p>Fotot är på väg.</p>}</div>
  </Sheet>;
}
