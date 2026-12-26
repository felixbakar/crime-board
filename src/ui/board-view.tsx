// The board on a phone: drag to look around, pinch to zoom, hold a card to move it.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { bounds } from '../core/layout.ts';
import { cardTitle } from '../core/model.ts';
import * as act from '../data/actions.ts';
import { BoardLayer } from '../shared/board.tsx';
import { useSnap } from '../shared/hooks.ts';
import { Icon } from './icons.tsx';
import { toast } from './shell.tsx';

interface View { x: number; y: number; k: number }
const MIN = 0.1, MAX = 1.6;
const HOLD = 260;
/** Kept between visits to the tab. */
let last: { scope: string; v: View } | null = null;

export function BoardView({ onCard, onThread, onAdd }: { onCard: (id: string) => void; onThread: (id: string) => void; onAdd: () => void }): ReactNode {
  const s = useSnap();
  const box = useRef<HTMLDivElement | null>(null), plane = useRef<HTMLDivElement | null>(null);
  const view = useRef<View>({ x: 0, y: 0, k: 0.5 });
  const [drag, setDrag] = useState<{ id: string; x: number; y: number } | null>(null);
  const [link, setLink] = useState<{ on: boolean; from: string }>({ on: false, from: '' });
  const g = useRef({ touches: new Map<number, { x: number; y: number }>(), moved: false, card: '', thread: '', timer: 0 as unknown as ReturnType<typeof setTimeout>, lift: null as { id: string; dx: number; dy: number; x: number; y: number } | null, start: { x: 0, y: 0 } });

  const paint = (smooth = false) => {
    const p = plane.current, v = view.current;
    if (!p) return;
    p.style.transition = smooth ? 'transform .35s cubic-bezier(.2,.8,.3,1)' : 'none';
    p.style.transform = `translate(${v.x}px, ${v.y}px) scale(${v.k})`;
    if (s.current) last = { scope: s.current.id, v: { ...v } };
  };
  const fit = (smooth: boolean, least = 0) => {
    const r = box.current!.getBoundingClientRect(), b = bounds(s.cards);
    const k = Math.min(1, Math.max(least, Math.min(r.width / b.w, (r.height - 20) / b.h)));
    let cx = b.x + b.w / 2, cy = b.y + b.h / 2;
    // When everything does not fit, start at the victim.
    const v = s.cards.filter((c) => c.kind === 'victim')[0];
    if (b.w * k > r.width && v) cx = v.x;
    if (b.h * k > r.height && v) cy = v.y;
    view.current = { k, x: r.width / 2 - cx * k, y: r.height / 2 - cy * k };
    paint(smooth);
  };
  const scope = s.current ? s.current.id : '';
  const had = useRef(0);
  useLayoutEffect(() => { if (last && last.scope === scope) { view.current = { ...last.v }; paint(); } else fit(false, 0.5); had.current = s.cards.length; }, [scope]);
  // The first cards decide the view; later ones only move it when they land outside.
  useEffect(() => {
    const n = s.cards.length;
    if (n > had.current && box.current) {
      const c = s.cards[n - 1], v = view.current, r = box.current.getBoundingClientRect(), x = c.x * v.k + v.x, y = c.y * v.k + v.y;
      if (had.current < 3) fit(true, 0.5);
      else if (x < 40 || y < 40 || x > r.width - 40 || y > r.height - 40) { view.current = { k: v.k, x: r.width / 2 - c.x * v.k, y: r.height / 2 - c.y * v.k }; paint(true); }
    }
    had.current = n;
  }, [s.cards.length]);

  const zoomAt = (px: number, py: number, f: number) => { const v = view.current, k = Math.max(MIN, Math.min(MAX, v.k * f)); view.current = { k, x: px - ((px - v.x) / v.k) * k, y: py - ((py - v.y) / v.k) * k }; paint(); };
  const local = (e: { clientX: number; clientY: number }) => { const r = box.current!.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const tap = (id: string, thread: string) => {
    if (link.on) {
      if (!id) return;
      if (!link.from) { setLink({ on: true, from: id }); return; }
      if (link.from === id) { setLink({ on: true, from: '' }); return; }
      const t = act.addThread(link.from, id);
      setLink({ on: false, from: '' }); onThread(t);
    } else if (thread) onThread(thread);
    else if (id) onCard(id);
  };

  const down = (e: PointerEvent) => {
    const st = g.current, p = local(e), el = e.target as Element;
    st.touches.set(e.pointerId, p);
    box.current!.setPointerCapture(e.pointerId);
    clearTimeout(st.timer);
    if (st.touches.size > 1) { st.moved = true; return; }
    st.moved = false; st.start = p; st.lift = null;
    const c = el.closest('[data-card]'), t = el.closest('[data-thread]');
    st.card = c ? c.getAttribute('data-card')! : ''; st.thread = t ? t.getAttribute('data-thread')! : '';
    const card = s.byId[st.card];
    if (card && !link.on) st.timer = setTimeout(() => {
      const v = view.current;
      st.lift = { id: card.id, dx: card.x - (p.x - v.x) / v.k, dy: card.y - (p.y - v.y) / v.k, x: card.x, y: card.y };
      if (navigator.vibrate) navigator.vibrate(12);
      setDrag({ id: card.id, x: card.x, y: card.y });
    }, HOLD);
  };
  const move = (e: PointerEvent) => {
    const st = g.current, was = st.touches.get(e.pointerId), p = local(e), v = view.current;
    if (!was) return;
    if (st.lift) { st.lift.x = (p.x - v.x) / v.k + st.lift.dx; st.lift.y = (p.y - v.y) / v.k + st.lift.dy; setDrag({ id: st.lift.id, x: st.lift.x, y: st.lift.y }); st.touches.set(e.pointerId, p); return; }
    if (st.touches.size === 1) {
      if (!st.moved && Math.hypot(p.x - st.start.x, p.y - st.start.y) < 8) return;
      if (!st.moved) { st.moved = true; clearTimeout(st.timer); st.touches.set(e.pointerId, p); return; }
      view.current = { k: v.k, x: v.x + p.x - was.x, y: v.y + p.y - was.y }; paint();
    } else {
      const o = Array.from(st.touches.entries()).filter(([id]) => id !== e.pointerId)[0][1];
      const a = Math.hypot(was.x - o.x, was.y - o.y), z = Math.hypot(p.x - o.x, p.y - o.y);
      const mx = (p.x + o.x) / 2, my = (p.y + o.y) / 2;
      view.current = { k: v.k, x: v.x + (p.x - was.x) / 2, y: v.y + (p.y - was.y) / 2 };
      if (a > 0) zoomAt(mx, my, z / a); else paint();
    }
    st.touches.set(e.pointerId, p);
  };
  const up = (e: PointerEvent) => {
    const st = g.current;
    if (!st.touches.delete(e.pointerId)) return;
    clearTimeout(st.timer);
    if (st.lift) { act.moveCard(st.lift.id, st.lift.x, st.lift.y); st.lift = null; setDrag(null); return; }
    if (!st.moved && !st.touches.size && e.type === 'pointerup') tap(st.card, st.thread);
  };
  // Scrolling and pinching the page itself must not start on the board.
  useEffect(() => {
    const el = box.current!;
    const wheel = (e: WheelEvent) => { e.preventDefault(); const p = local(e); zoomAt(p.x, p.y, Math.exp(-e.deltaY * 0.0016)); };
    const stop = (e: Event) => e.preventDefault();
    el.addEventListener('wheel', wheel, { passive: false }); el.addEventListener('touchmove', stop, { passive: false }); el.addEventListener('gesturestart', stop);
    return () => { el.removeEventListener('wheel', wheel); el.removeEventListener('touchmove', stop); el.removeEventListener('gesturestart', stop); };
  }, []);

  const from = s.byId[link.from];
  return <div className="boardview">
    <div className="pan" ref={box} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onContextMenu={(e: Event) => e.preventDefault()}
      onKeyDown={(e: KeyboardEvent) => { const id = (e.target as Element).getAttribute('data-card'); if (id && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); tap(id, ''); } }}>
      <div className="plane" ref={plane}><BoardLayer cards={s.cards} threads={s.threads} nums={s.nums} drag={drag} picked={link.from} interactive /></div>
    </div>
    {s.cards.length === 0 ? <div className="emptyboard"><h2>Tavlan är tom</h2><p>Börja med den som har dött. Sedan misstänkta, vittnen och ledtrådar allt eftersom ni hittar dem.</p><button className="btn main" onClick={onAdd}>Lägg till det första kortet</button></div>
      : link.on ? <div className="hintbar" role="status"><span>{from ? `Tryck på kortet som hör ihop med ${cardTitle(from)}` : 'Tryck på det första kortet'}</span><button onClick={() => setLink({ on: false, from: '' })}>Avbryt</button></div>
        : <div className="tools">
          {s.cards.length > 1 && <button onClick={() => setLink({ on: true, from: '' })}><Icon n="thread" /><span>Dra tråd</span></button>}
          {s.cards.length > 1 && <button onClick={() => { const undo = act.tidy(); toast('Tavlan är ordnad', undo); setTimeout(() => fit(true, 0), 60); }}><Icon n="tidy" /><span>Ordna</span></button>}
          <button onClick={() => fit(true)}><Icon n="fit" /><span>Visa allt</span></button>
        </div>}
  </div>;
}
