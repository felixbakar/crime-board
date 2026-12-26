// The board itself: cards, pins and threads. The phones and the tv draw it with the same code.
import type { ReactNode } from 'react';
import { CARD_H, CARD_W, curve, pin, type Pt } from '../core/layout.ts';
import { cardTitle, isPerson, KIND_NAME, type Card, type Thread } from '../core/model.ts';
import { clock } from '../core/timeline.ts';
import { useThumb } from './hooks.ts';

export const PHOTO_W = 220;
export const PHOTO_H = 184;

/** What stands in for a photo that has not been taken. */
export function Stand({ kind }: { kind: Card['kind'] }): ReactNode {
  return <svg className="stand" viewBox="0 0 220 184" aria-hidden="true">
    {isPerson(kind) ? <><circle cx="110" cy="74" r="36" /><path d="M38 184c4-46 34-66 72-66s68 20 72 66z" /></>
      : kind === 'place' ? <path d="M110 36 44 92h16v62h36v-38h28v38h36V92h16z" />
        : <path d="M98 38a44 44 0 1 0 25 80l33 33 13-13-33-33a44 44 0 0 0-38-67zm0 17a27 27 0 1 1 0 54 27 27 0 0 1 0-54z" fillRule="evenodd" />}
  </svg>;
}

export function Thumb({ card, w = PHOTO_W * 1.5, h = PHOTO_H * 1.5 }: { card: Card; w?: number; h?: number }): ReactNode {
  const url = useThumb(card.photo, card.crop, w, h);
  return <span className={'ph' + (url ? '' : ' empty')}>{url ? <img src={url} alt="" draggable={false} /> : <Stand kind={card.kind} />}</span>;
}

/** The yellow numbered markers put next to finds at a scene. */
export function Marker({ n }: { n: number }): ReactNode {
  return <span className="marker"><svg viewBox="0 0 64 58" aria-hidden="true"><path d="M17 3h30l14 52H3z" /></svg><b>{n}</b></span>;
}

export const deathLine = (c: Card): string => [c.t !== null ? 'Död ' + clock(c.t) : '', c.cause].filter(Boolean).join(', ');

/** A small, steady tilt per card, as if pinned up by hand. */
const tilt = (id: string): number => { let h = 0; for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) % 997; return ((h % 7) - 3) * 0.45; };

export function CardFace({ card, n }: { card: Card; n?: number }): ReactNode {
  const c = card;
  if (c.kind === 'note' && !c.photo) return <span className="face note"><span className="write">{c.name && <b>{c.name}</b>}{c.desc}</span></span>;
  const sub = c.kind === 'victim' ? deathLine(c) || c.role : isPerson(c.kind) ? c.role || (c.kind === 'witness' ? c.desc : '') : c.desc;
  return <span className={'face' + (c.status ? ' is-' + c.status : '')}>
    <Thumb card={c} />
    <b className="tape">{cardTitle(c)}</b>
    <span className="sub">{sub || KIND_NAME[c.kind]}</span>
    {c.kind === 'clue' && n ? <Marker n={n} /> : null}
    {c.status === 'cleared' && <span className="stamp">Avskriven</span>}
    {c.status === 'main' && <span className="flag">Huvudmisstänkt</span>}
    {c.status === 'killer' && <span className="flag">Mördaren</span>}
  </span>;
}

interface Props {
  cards: Card[]; threads: Thread[]; nums: { [id: string]: number };
  /** Temporary place of a card that is being dragged. */
  drag?: { id: string; x: number; y: number } | null;
  picked?: string; fresh?: { [id: string]: boolean }; interactive?: boolean;
}

export function BoardLayer({ cards, threads, nums, drag, picked, fresh, interactive }: Props): ReactNode {
  const at: { [id: string]: Pt } = {};
  for (const c of cards) at[c.id] = drag && drag.id === c.id ? drag : c;
  const all = cards.map((c) => at[c.id]);
  // Short threads have the least choice of where to put their label, so they go first.
  const far = (t: Thread) => Math.abs(at[t.a].x - at[t.b].x) + Math.abs(at[t.a].y - at[t.b].y), labels: Pt[] = [];
  const lines = threads.slice().sort((a, b) => far(a) - far(b) || (a.id < b.id ? -1 : 1)).map((t) => { const c = curve(at[t.a], at[t.b], all, labels); if (t.label) labels.push(c.mid); return { t, c }; });
  return <div className="layer">
    <svg className="threads" width="1" height="1" aria-hidden="true">
      {lines.map(({ t, c }) => <g key={t.id} className={'th c-' + t.colour}>
        <path className="shade" d={c.d} /><path className="line" d={c.d} /><circle cx={c.from.x} cy={c.from.y} r="7" /><circle cx={c.to.x} cy={c.to.y} r="7" />
      </g>)}
    </svg>
    {cards.map((c) => <div key={c.id} data-card={c.id}
      className={'card k-' + c.kind + (picked === c.id ? ' picked' : '') + (drag && drag.id === c.id ? ' lifted' : '') + (fresh && fresh[c.id] ? ' fresh' : '')}
      style={{ width: CARD_W + 'px', height: CARD_H + 'px', transform: `translate(${at[c.id].x - CARD_W / 2}px, ${at[c.id].y - CARD_H / 2}px) rotate(${tilt(c.id)}deg)` }}
      {...(interactive ? { role: 'button', tabIndex: 0, 'aria-label': `${KIND_NAME[c.kind]}: ${cardTitle(c)}` } : {})}>
      <CardFace card={c} n={nums[c.id]} />
    </div>)}
    <svg className="pins" width="1" height="1" aria-hidden="true">
      {cards.map((c) => { const p = pin(at[c.id]); return <g key={c.id} className={'k-' + c.kind}><circle className="ps" cx={p.x + 2} cy={p.y + 4} r="8" /><circle className="pp" cx={p.x} cy={p.y} r="8" /><circle className="pl" cx={p.x - 2.5} cy={p.y - 2.5} r="2.5" /></g>; })}
    </svg>
    {lines.map(({ t, c }) => (t.label || interactive) && <span key={t.id} data-thread={t.id} className={'tag c-' + t.colour + (t.label ? '' : ' bare')} style={{ transform: `translate(${c.mid.x}px, ${c.mid.y}px) translate(-50%, -50%)` }}>{t.label}</span>)}
  </div>;
}
