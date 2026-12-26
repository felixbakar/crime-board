import type { ReactNode } from 'react';
import { cardTitle, KIND_PLURAL, KINDS, type Kind } from '../core/model.ts';
import type { Moment } from '../core/timeline.ts';
import { Thumb } from '../shared/board.tsx';
import { useSnap } from '../shared/hooks.ts';
import { CardRow, timeText } from './card.tsx';
import { Icon } from './icons.tsx';

export function CardList({ onCard, onAdd }: { onCard: (id: string) => void; onAdd: (k: Kind) => void }): ReactNode {
  const s = useSnap();
  return <div className="page">
    {KINDS.map((k) => { const list = s.cards.filter((c) => c.kind === k); return <section key={k} className="group">
      <header><h2>{KIND_PLURAL[k]}</h2>{list.length > 0 && <span>{list.length}</span>}<button className="round" aria-label={'Lägg till ' + KIND_PLURAL[k].toLowerCase()} onClick={() => onAdd(k)}><Icon n="plus" /></button></header>
      {list.map((c) => <CardRow key={c.id} card={c} n={s.nums[c.id]} onOpen={() => onCard(c.id)} warn={s.clashes.some((x) => x.person === c.id)} />)}
    </section>; })}
  </div>;
}

export function TimeList({ onEvent, onCard }: { onEvent: (id?: string) => void; onCard: (id: string) => void }): ReactNode {
  const s = useSnap(), days: number[] = [];
  for (const m of s.moments) if (days.indexOf(m.day) < 0) days.push(m.day);
  const bad = (m: Moment) => s.clashes.some((c) => c.a.id === m.id || c.b.id === m.id);
  if (!s.moments.length) return <div className="page"><div className="emptyboard inpage"><h2>Inga tider än</h2><p>Lägg in när saker hände och vilka som var var. Säger någon emot sig själv syns det här.</p><button className="btn main" onClick={() => onEvent()}>Lägg till en tidpunkt</button></div></div>;
  return <div className="page">
    {s.clashes.map((c, i) => <p key={i} className="clash"><Icon n="warn" /><span><b>{cardTitle(s.byId[c.person])}</b> kan inte vara på två ställen: {c.a.place} {timeText(c.a)} och {c.b.place} {timeText(c.b)}.</span></p>)}
    {days.map((d) => <section key={d} className="group">
      {days.length > 1 && <header><h2>Dag {d}</h2></header>}
      <ol className="times">{s.moments.filter((m) => m.day === d).map((m) => <li key={m.id + (m.death ? 'd' : '')} className={(m.death ? 'death' : '') + (bad(m) ? ' bad' : '')}>
        <button onClick={() => (m.death ? onCard(m.id) : onEvent(m.id))}>
          <time>{timeText(m)}</time>
          <span className="what"><b>{m.text || m.who.map((w) => cardTitle(s.byId[w])).join(', ')}</b>
            {(m.place || m.src) && <small>{[m.place, m.src && 'enligt ' + cardTitle(s.byId[m.src])].filter(Boolean).join(', ')}</small>}
            {!m.death && m.text && m.who.length > 0 && <span className="who">{m.who.map((w) => <span key={w}><Thumb card={s.byId[w]} w={96} h={80} /><small>{cardTitle(s.byId[w])}</small></span>)}</span>}
          </span>
        </button></li>)}</ol>
    </section>)}
    <button className="btn quiet wide" onClick={() => onEvent()}><Icon n="plus" /><span>Lägg till en tidpunkt</span></button>
  </div>;
}
