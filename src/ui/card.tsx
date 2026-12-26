// One card up close: the facts, its threads and its times.
import { useState, type ReactNode } from 'react';
import { cardTitle, isPerson, KIND_NAME, KIND_PLURAL, KINDS, type Card } from '../core/model.ts';
import { clock } from '../core/timeline.ts';
import * as act from '../data/actions.ts';
import { deathLine, Marker, Thumb } from '../shared/board.tsx';
import { useSnap } from '../shared/hooks.ts';
import { StatusPicker, ThreadSheet } from './forms.tsx';
import { Icon } from './icons.tsx';
import { PhotoView } from './photo.tsx';
import { Sheet, toast } from './shell.tsx';

export const timeText = (m: { t: number | null; t2: number | null }): string => (m.t === null ? 'Okänd tid' : clock(m.t) + (m.t2 !== null && m.t2 !== m.t ? '–' + clock(m.t2) : ''));

function Fact({ label, text }: { label: string; text: string }): ReactNode { return text ? <div className="fact"><dt>{label}</dt><dd>{text}</dd></div> : null; }

export function CardSheet({ id, onClose, onEdit, onEvent }: { id: string; onClose: () => void; onEdit: (c: Card) => void; onEvent: (event?: string, who?: string) => void }): ReactNode {
  const s = useSnap(), c = s.byId[id];
  const [view, setView] = useState<'' | 'photo' | 'pick' | 'accuse'>('');
  const [thread, setThread] = useState('');
  if (!c) return null;
  const threads = s.threads.filter((t) => t.a === id || t.b === id), mine = s.moments.filter((m) => !m.death && m.who.indexOf(id) >= 0);
  const said = s.events.filter((e) => e.src === id), clash = s.clashes.filter((x) => x.person === id), onTv = s.room.focus === id;
  const linked = threads.map((t) => (t.a === id ? t.b : t.a));
  const hero = <div className={'hero k-' + c.kind}>
    {c.photo ? <button className="pic" onClick={() => setView('photo')} aria-label="Visa hela fotot"><Thumb card={c} w={880} h={736} mark /></button> : c.kind !== 'note' && <span className="pic"><Thumb card={c} mark /></span>}
    {c.kind === 'clue' && <Marker n={s.nums[c.id]} />}
    <div className="band"><h2>{cardTitle(c)}</h2><p>{(c.kind === 'victim' && deathLine(c)) || c.role || KIND_NAME[c.kind]}</p>{c.kind === 'victim' && deathLine(c) && c.role && <p>{c.role}</p>}</div>
  </div>;
  return <Sheet title={cardTitle(c)} onClose={onClose} tall hero={hero} foot={<>
    <button className="btn main" onClick={() => { act.tvFocus(onTv ? '' : id); toast(onTv ? 'Tv:n visar tavlan igen' : 'Visas stort på tv:n'); }}><Icon n="tv" /><span>{onTv ? 'Sluta visa på tv:n' : 'Visa på tv:n'}</span></button>
    <button className="btn quiet" onClick={() => onEdit(c)}><Icon n="edit" /><span>Ändra</span></button>
  </>}>
    {c.kind === 'suspect' && <StatusPicker card={c} />}
    <dl><Fact label="Motiv" text={c.motive} /><Fact label="Alibi" text={c.alibi} /><Fact label="Plats" text={c.place} /><Fact label={c.kind === 'witness' ? 'Har sett eller hört' : 'Beskrivning'} text={c.kind === 'note' && !c.name && cardTitle(c) === c.desc ? '' : c.desc} /></dl>

    {clash.map((x, i) => <p key={i} className="clash"><Icon n="warn" /><span>Kan inte vara på två ställen: {x.a.place} {timeText(x.a)} och {x.b.place} {timeText(x.b)}.</span></p>)}

    <section><h3>Trådar</h3>
      {threads.map((t) => { const o = s.byId[t.a === id ? t.b : t.a]; return <button key={t.id} className="line person" onClick={() => setThread(t.id)}><i className={'cord c-' + t.colour} /><Thumb card={o} w={165} h={138} /><span><b>{cardTitle(o)}</b>{t.label && <small>{t.label}</small>}</span></button>; })}
      {s.cards.length > 1 && <button className="btn quiet" onClick={() => setView('pick')}><Icon n="thread" /><span>Dra en tråd till ett annat kort</span></button>}
    </section>
    {isPerson(c.kind) && <section><h3>Tider</h3>
      {mine.map((m) => <button key={m.id} className="line" onClick={() => onEvent(m.id)}><time>{timeText(m)}</time><span><b>{m.text || m.place}</b>{m.text && m.place && <small>{m.place}</small>}</span></button>)}
      <button className="btn quiet" onClick={() => onEvent(undefined, id)}><Icon n="time" /><span>Lägg till en tid</span></button>
    </section>}
    {said.length > 0 && <section><h3>Har berättat</h3>{said.map((m) => <button key={m.id} className="line" onClick={() => onEvent(m.id)}><time>{timeText(m)}</time><span><b>{m.text || m.place}</b></span></button>)}</section>}
    <section className="last">
      {c.kind === 'suspect' && <button className="btn quiet" onClick={() => setView('accuse')}>Peka ut som mördaren</button>}
      {c.by && <p className="by">Upplagt av {c.by}</p>}
      <button className="btn danger" onClick={() => { const undo = act.removeCard(id); toast(`${cardTitle(c)} är borttagen`, undo); onClose(); }}>Ta bort kortet</button>
    </section>

    {view === 'photo' && <PhotoView photo={c.photo} title={cardTitle(c)} onClose={() => setView('')} />}
    {view === 'accuse' && <Sheet title="Är ni säkra?" onClose={() => setView('')} foot={<button className="btn main" onClick={() => { act.accuse(id); setView(''); toast('Mördaren visas på tv:n'); }}>Avslöja på tv:n</button>}><p>Tv:n visar {cardTitle(c)} som mördaren, i helskärm. Ni kan ändra er efteråt.</p></Sheet>}
    {view === 'pick' && <Sheet title="Dra tråd till" onClose={() => setView('')} tall>
      {KINDS.map((k) => { const list = s.cards.filter((x) => x.kind === k && x.id !== id && linked.indexOf(x.id) < 0); return list.length > 0 && <section key={k}><h3>{KIND_PLURAL[k]}</h3>{list.map((x) => <CardRow key={x.id} card={x} n={s.nums[x.id]} onOpen={() => { setView(''); setThread(act.addThread(id, x.id)); }} />)}</section>; })}
    </Sheet>}
    {thread && <ThreadSheet id={thread} onClose={() => setThread('')} />}
  </Sheet>;
}

export function CardRow({ card: c, n, onOpen, warn }: { card: Card; n?: number; onOpen: () => void; warn?: boolean }): ReactNode {
  const sub = c.kind === 'victim' ? deathLine(c) || c.role : c.kind === 'suspect' ? (c.status === 'cleared' ? 'Avskriven' : c.status === 'main' ? 'Huvudmisstänkt' : c.status === 'killer' ? 'Mördaren' : c.role || c.motive) : c.role || (c.name ? c.desc : '');
  return <button className={'cardrow k-' + c.kind + (c.status ? ' is-' + c.status : '')} onClick={onOpen}>
    <span className="pic">{c.kind === 'note' && !c.photo ? <i className="lines" /> : <Thumb card={c} w={165} h={138} mark />}{c.kind === 'clue' && n ? <Marker n={n} /> : null}</span>
    <span className="txt"><b>{cardTitle(c)}</b>{sub && <small>{sub}</small>}</span>{warn && <Icon n="warn" />}
  </button>;
}
