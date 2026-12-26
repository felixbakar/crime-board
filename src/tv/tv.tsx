// The tv: only shows, never asks. What it shows is chosen on a phone, or with the arrow keys on
// the remote. Everything is laid out on a 1920 by 1080 stage that is scaled to the screen.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { newCode } from '../core/crypt.ts';
import { bounds } from '../core/layout.ts';
import { cardTitle, isPerson, KIND_NAME, toCard, type Card, type TvMode } from '../core/model.ts';
import { makeQr, qrPath } from '../core/qr-make.ts';
import { clock, span, type Moment } from '../core/timeline.ts';
import * as act from '../data/actions.ts';
import { waitForPairing } from '../data/pair.ts';
import { store } from '../data/store.ts';
import { Sync } from '../data/sync.ts';
import { BoardLayer, deathLine, Marker, Thumb } from '../shared/board.tsx';
import { usePhoto, useSnap, useSyncState } from '../shared/hooks.ts';

const sync = new Sync(store, 'tv');
const MODES: TvMode[] = ['board', 'suspects', 'time'];
const W = 1920, H = 1080;
const OPENED = Date.now();

function useStage(): string {
  const get = () => { const k = Math.min(innerWidth / W, innerHeight / H); return `translate(${(innerWidth - W * k) / 2}px, ${(innerHeight - H * k) / 2}px) scale(${k})`; };
  const [t, set] = useState(get);
  useEffect(() => { const f = () => set(get()); addEventListener('resize', f); return () => removeEventListener('resize', f); }, []);
  return t;
}

export function Tv(): ReactNode {
  const s = useSnap(), stage = useStage();
  useEffect(() => {
    if (!s.secret) return;
    void sync.start();
    const wake = () => { if (document.visibilityState === 'visible') sync.nudge(); };
    document.addEventListener('visibilitychange', wake); addEventListener('online', wake);
    return () => { document.removeEventListener('visibilitychange', wake); removeEventListener('online', wake); sync.stop(); };
  }, [s.secret]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const right = e.key === 'ArrowRight', left = e.key === 'ArrowLeft';
      if (store.get().current && (right || left)) { const m = store.get().room; act.tvMode(m.focus || m.reveal ? m.mode : MODES[(MODES.indexOf(m.mode) + (right ? 1 : 2)) % 3]); }
      if (e.key === 'Enter') full();
    };
    addEventListener('keydown', key); addEventListener('click', full);
    return () => { removeEventListener('keydown', key); removeEventListener('click', full); };
  }, []);
  if (!s.ready) return null;
  const focus = s.byId[s.room.focus], reveal = s.byId[s.room.reveal];
  return <div className="stage" style={{ transform: stage }}>
    {!s.secret ? <Pair /> : !s.current ? <Waiting />
      : reveal ? <Reveal card={reveal} /> : focus ? <Focus card={focus} /> : s.room.mode === 'suspects' ? <Suspects /> : s.room.mode === 'time' ? <Lanes /> : <Board />}
  </div>;
}

function full() {
  const d = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => void };
  if (document.fullscreenElement) return;
  try { if (d.requestFullscreen) { const p = d.requestFullscreen(); if (p && p.catch) p.catch(() => undefined); } else if (d.webkitRequestFullscreen) d.webkitRequestFullscreen(); } catch { /* the tv has no full screen */ }
}

function Pair(): ReactNode {
  const [code] = useState(newCode), [up, setUp] = useState(false);
  const base = location.origin + location.pathname.replace(/tv\/[^/]*$/, '');
  const q = useMemo(() => makeQr(base + '#tv=' + code), [code]);
  useEffect(() => {
    let stop = () => undefined as void, on = true;
    void waitForPairing(code, (secret) => { if (on) void store.setIdentity({ secret, name: 'Tv' }); }, (u) => { if (on) setUp(u); }).then((f) => { if (on) stop = f; else f(); });
    return () => { on = false; stop(); };
  }, []);
  return <div className="pairing">
    <div className="left"><h1>Crime board</h1><p>Öppna Crime board i mobilen, gå till fliken Tv och skriv in koden.</p><p className="code">{code}</p>
      <p className="small">{up ? 'Redo. Tryck på OK på fjärrkontrollen för helskärm.' : 'Ansluter till internet'}</p></div>
    {q && <div className="right"><svg viewBox={`-3 -3 ${q.dim + 6} ${q.dim + 6}`}><rect x="-3" y="-3" width={q.dim + 6} height={q.dim + 6} fill="#fff" /><path d={qrPath(q)} fill="#10262c" /></svg><p className="small">Eller rikta mobilens kamera hit</p></div>}
  </div>;
}

function Waiting(): ReactNode {
  const st = useSyncState(sync);
  return <div className="waiting"><h1>{st.fresh ? 'Inget fall är öppet' : 'Hämtar tavlan'}</h1><p>{st.fresh ? 'Skapa ett fall i mobilen, så visas det här.' : 'Det tar några sekunder.'}</p></div>;
}

function Head({ children }: { children?: ReactNode }): ReactNode {
  const s = useSnap(), st = useSyncState(sync);
  return <header><h1>{s.current!.name}</h1>{children}{!st.up && <span className="offline">Inget internet, visar det senaste</span>}</header>;
}

/** Cards that arrived a moment ago, so that everyone sees what is new. */
function useFresh(): { [id: string]: boolean } {
  const [fresh, set] = useState<{ [id: string]: boolean }>({});
  useEffect(() => {
    store.onRemote = (now, before) => {
      if (before || now.k !== 'card' || toCard(now).at < Math.max(OPENED, Date.now() - 90000)) return;
      set((f) => ({ ...f, [now.i]: true }));
      setTimeout(() => set((f) => { const n = { ...f }; delete n[now.i]; return n; }), 7000);
    };
    return () => { store.onRemote = () => undefined; };
  }, []);
  return fresh;
}

function Board(): ReactNode {
  const s = useSnap(), fresh = useFresh(), strip = s.moments.some((m) => m.t !== null);
  const top = 88, area = { w: W - 72, h: H - top - (strip ? 172 : 24) };
  const b = bounds(s.cards, 22), k = Math.min(1.35, area.w / b.w, area.h / b.h);
  const x = W / 2 - (b.x + b.w / 2) * k, y = top + area.h / 2 - (b.y + b.h / 2) * k;
  return <div className="wall"><Head />
    {!s.cards.length && <div className="waiting"><h1>Tavlan är tom</h1><p>Lägg in det första kortet i mobilen.</p></div>}
    <div className="plane" style={{ transform: `translate(${x}px, ${y}px) scale(${k})` }}><BoardLayer cards={s.cards} threads={s.threads} nums={s.nums} fresh={fresh} /></div>
    {strip && <Strip />}
  </div>;
}

const COLS = 8;
/** The hours around the death along the bottom. The whole night has its own view. */
function Strip(): ReactNode {
  const s = useSnap(), all = s.moments.filter((m) => m.t !== null);
  const death = all.map((m) => m.death).indexOf(true);
  const from = Math.max(0, Math.min(all.length - COLS, death < 0 ? all.length - COLS : death - 4)), list = all.slice(from, from + COLS), after = all.length - from - list.length;
  const days = all.some((m) => m.day !== all[0].day);
  return <div className="strip"><div className="in">
    {list.map((m, i) => <div key={m.id} className={'at' + (m.death ? ' death' : '')} style={{ left: (i * 100) / list.length + '%', width: 100 / list.length + '%' }}>
      <b>{days ? `Dag ${m.day} ` : ''}{clock(m.t!)}</b><p>{line(m, s.byId)}</p></div>)}
    {from > 0 && <span className="more first">{from} tidigare</span>}{after > 0 && <span className="more">{after} senare</span>}
  </div></div>;
}
/** First names are enough along the bottom, but "Dr" or "Fru" alone says nothing. */
function shortName(n: string): string {
  const w = n.split(' ');
  return w.length > 1 && /^(\S{1,2}\.?|fru|herr|fröken|doktor|professor|grevinnan?|greven?|baronen?|kapten|överste|kommissarie|lady|lord|miss|mrs|sir)$/i.test(w[0]) ? w[0] + ' ' + w[1] : w[0];
}
function line(m: Moment, byId: { [id: string]: Card }): string {
  if (m.death) return m.text;
  const who = m.who.map((w) => shortName(cardTitle(byId[w]))).join(', ');
  return [who, m.text || m.place].filter(Boolean).join(': ');
}

function Suspects(): ReactNode {
  const s = useSnap(), rank = { killer: 0, main: 1, '': 2, cleared: 3 };
  const list = s.cards.filter((c) => c.kind === 'suspect').sort((a, b) => rank[a.status] - rank[b.status] || a.at - b.at);
  const h = Math.min(220, Math.floor((H - 96 - 60 - 24) / Math.max(1, list.length)));
  return <div className="wall"><Head />
    {!list.length ? <div className="waiting"><h1>Inga misstänkta än</h1><p>Lägg till dem i mobilen.</p></div> : <div className="table">
      <div className="cols"><span className="c1">Misstänkt</span><span className="c2">Motiv</span><span className="c3">Alibi</span></div>
      {list.map((c) => <div key={c.id} className={'trow' + (c.status ? ' is-' + c.status : '') + (h < 150 ? ' low' : '')} style={{ height: h - 10 + 'px' }}>
        <span className="c1"><span className="pic" style={{ width: (h - 10) * 1.2 + 'px' }}><Thumb card={c} mark /></span><span className="nm"><b>{cardTitle(c)}</b><small>{c.status === 'main' ? 'Huvudmisstänkt' : c.status === 'cleared' ? 'Avskriven' : c.status === 'killer' ? 'Mördaren' : c.role}</small></span></span>
        <span className="c2"><span>{c.motive || 'Okänt'}</span></span><span className="c3"><span>{c.alibi || 'Okänt'}</span>{s.clashes.some((x) => x.person === c.id) && <b className="warn">Krockar i tidslinjen</b>}</span>
      </div>)}
    </div>}
  </div>;
}

interface Seg { day: number; from: number; to: number; step: number; x: number; w: number }
const LEFT = 330, RIGHT = 80;
/** Who was where when: one row per person, a common scale, and the death as a line through all. */
function Lanes(): ReactNode {
  const s = useSnap(), timed = s.moments.filter((m) => m.t !== null);
  const days: number[] = [];
  for (const m of timed) if (days.indexOf(m.day) < 0) days.push(m.day);
  const spans = days.map((d) => ({ day: d, ...span(timed.filter((m) => m.day === d))! }));
  const total = spans.reduce((n, d) => n + d.to - d.from, 0), room = W - LEFT - RIGHT - (spans.length - 1) * 40;
  let x = LEFT;
  const segs: Seg[] = spans.map((d) => { const w = (room * (d.to - d.from)) / total, seg = { ...d, x, w }; x += w + 40; return seg; });
  const at = (day: number, t: number) => { const g = segs.filter((v) => v.day === day)[0]; return g.x + ((t - g.from) / (g.to - g.from)) * g.w; };

  const people = s.cards.filter((c) => isPerson(c.kind) && timed.some((m) => !m.death && m.who.indexOf(c.id) >= 0));
  const rows = [...people.map((c) => ({ id: c.id, card: c as Card | null, list: timed.filter((m) => !m.death && m.who.indexOf(c.id) >= 0) })), { id: 'all', card: null, list: timed.filter((m) => !m.death && !m.who.length) }].filter((r) => r.list.length);
  const BOX = 236;
  const laid = rows.map((r) => {
    const ends: number[] = [];
    const items = r.list.map((m) => {
      const a = at(m.day, m.t!), wide = m.t2 !== null && m.t2 > m.t! ? at(m.day, m.t2) - a : 0, need = 44 + Math.max(17 * 5 + m.place.length * 14, m.text.length * 12.5), w = Math.max(BOX, Math.min(400, need), wide), left = Math.min(a, W - RIGHT - w);
      let sub = 0; while (ends[sub] !== undefined && ends[sub] > left - 6) sub++;
      ends[sub] = left + w;
      return { m, a, wide, w, left, sub };
    });
    return { ...r, items, subs: ends.length };
  });
  const SUB = 84, h = laid.reduce((n, r) => n + r.subs * SUB + 14, 0), space = H - 96 - 70 - 30, k = Math.min(1, space / Math.max(1, h));
  const bad = (m: Moment, p: string) => s.clashes.some((c) => c.person === p && (c.a.id === m.id || c.b.id === m.id));
  let y = 0;
  return <div className="wall"><Head />
    {!timed.length ? <div className="waiting"><h1>Inga tider än</h1><p>Lägg in när saker hände i mobilen.</p></div> : <div className="lanes">
      {segs.map((g) => <div key={g.day} className="axis">{segs.length > 1 && <b className="day" style={{ left: g.x + 'px' }}>Dag {g.day}</b>}
        {Array.from({ length: Math.floor((g.to - g.from) / g.step) + 1 }, (_, i) => g.from + i * g.step).map((t) => <span key={t} className="tick" style={{ left: at(g.day, t) + 'px' }}><i />{clock(t)}</span>)}</div>)}
      {s.moments.filter((m) => m.death && m.t !== null).map((m) => <div key={m.id} className="deathline" style={{ left: at(m.day, m.t!) + 'px' }}><b>{m.text} {clock(m.t!)}</b></div>)}
      <div className="rows" style={{ transform: `scale(1, ${k})` }}>
        {laid.map((r) => { const top = y; y += r.subs * SUB + 14; return <div key={r.id} className="lane" style={{ top: top + 'px', height: r.subs * SUB + 'px' }}>
          <div className="who" style={{ transform: `scale(${k}, 1)` }}>{r.card ? <><Thumb card={r.card} /><b>{cardTitle(r.card)}</b></> : <b>Övrigt</b>}</div>
          {r.items.map(({ m, a, wide, w, left, sub }) => <div key={m.id} className={'ev' + (r.card && bad(m, r.card.id) ? ' bad' : '')} style={{ left: left + 'px', width: w + 'px', top: sub * SUB + 'px' }}>
            <i style={{ left: a - left + 'px', width: Math.max(8, wide) + 'px' }} />
            <p style={{ transform: `scale(${k}, 1)`, width: w / k + 'px' }}><b>{clock(m.t!)}{m.t2 !== null && m.t2 > m.t! ? '–' + clock(m.t2) : ''}</b> {m.place && m.text ? <>{m.place}<small>{m.text}</small></> : m.place || m.text}</p>
          </div>)}
        </div>; })}
      </div>
    </div>}
  </div>;
}

function Focus({ card: c }: { card: Card }): ReactNode {
  const s = useSnap(), url = usePhoto(c.photo);
  const threads = s.threads.filter((t) => t.a === c.id || t.b === c.id).slice(0, 7);
  const facts: [string, string][] = [['Motiv', c.motive], ['Alibi', c.alibi], ['Plats', c.place], [c.kind === 'witness' ? 'Har sett eller hört' : '', c.desc]];
  const long = facts.reduce((n, f) => n + f[1].length, 0);
  const pic = c.photo || c.kind !== 'note';
  return <div className={'focus k-' + c.kind + (pic ? '' : ' nopic')}>
    {pic && <div className="photo">{url ? <img src={url} alt="" /> : <Thumb card={c} />}{c.kind === 'clue' && <Marker n={s.nums[c.id]} />}</div>}
    <div className={'text' + (long > 420 ? ' long' : '')}>
      <span className={'kindtag' + (c.status === 'main' || c.status === 'killer' ? ' hot' : '')}>{c.status === 'main' ? 'Huvudmisstänkt' : c.status === 'cleared' ? 'Avskriven' : c.status === 'killer' ? 'Mördaren' : KIND_NAME[c.kind]}</span>
      <h1>{cardTitle(c)}</h1>
      {c.kind === 'victim' && deathLine(c) && <p className="lead">{deathLine(c)}</p>}{c.role && <p className="lead">{c.role}</p>}
      {facts.filter((f) => f[1]).map(([a, b], i) => <div key={i} className="fact">{a && <b>{a}</b>}<p>{b}</p></div>)}
      {threads.length > 0 && <div className="links">{threads.map((t) => <p key={t.id} className={'c-' + t.colour}><i /><b>{cardTitle(s.byId[t.a === c.id ? t.b : t.a])}</b>{t.label && <span> {t.label}</span>}</p>)}</div>}
    </div>
  </div>;
}

function Reveal({ card: c }: { card: Card }): ReactNode {
  const box = useRef<HTMLDivElement | null>(null);
  return <div className="reveal" ref={box}><div className="print"><Thumb card={c} w={880} h={736} /></div><div className="verdict"><p>Mördaren är</p><h1>{cardTitle(c)}</h1>{c.motive && <p className="why">{c.motive}</p>}</div></div>;
}
