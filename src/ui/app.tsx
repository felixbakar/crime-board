import { useEffect, useRef, useState, type ReactNode } from 'react';
import { cardTitle, toCard, type Card, type Kind } from '../core/model.ts';
import * as act from '../data/actions.ts';
import { addDemo } from '../data/demo.ts';
import { store } from '../data/store.ts';
import { Sync } from '../data/sync.ts';
import { useSnap, useSyncState } from '../shared/hooks.ts';
import { BoardView } from './board-view.tsx';
import { CardSheet } from './card.tsx';
import { MoreSheet, PairBox, TvPage } from './connect.tsx';
import { AddSheet, CardForm, EventForm, ThreadSheet } from './forms.tsx';
import { Icon } from './icons.tsx';
import { CardList, TimeList } from './lists.tsx';
import { activate, useUpdate } from './pwa.ts';
import { Field, Sheet, toast, Toasts } from './shell.tsx';
import { secretIn, Start } from './start.tsx';

const sync = new Sync(store, 'phone');
type Tab = 'board' | 'cards' | 'time' | 'tv';
const TABS: { id: Tab; text: string }[] = [{ id: 'board', text: 'Tavlan' }, { id: 'cards', text: 'Kort' }, { id: 'time', text: 'Tider' }, { id: 'tv', text: 'Tv' }];
type Open = { is: 'add' | 'cases' | 'more' } | { is: 'card'; id: string } | { is: 'form'; kind: Kind; card?: Card } | { is: 'event'; id?: string; who?: string } | { is: 'thread'; id: string } | { is: 'pair'; code: string };

/** What a link asks for. The address is cleaned at once, so the secret does not stay in it. */
function readHash(): { join: string; tv: string } {
  const h = location.hash, tv = /tv=([A-Z0-9]{5})\b/.exec(h), out = { join: secretIn(h), tv: tv ? tv[1] : '' };
  if (h) history.replaceState(null, '', location.pathname + location.search);
  return out;
}

export function App(): ReactNode {
  const s = useSnap();
  const [asked, setAsked] = useState(readHash);
  const [tab, setTab] = useState<Tab>('board');
  // Sheets stack: a card opened from the list, its edit form on top.
  const [open, setOpen] = useState<Open[]>([]);
  const push = (o: Open) => setOpen((l) => [...l, o]);
  const pop = () => setOpen((l) => l.slice(0, -1));
  const swap = (o: Open) => setOpen((l) => [...l.slice(0, -1), o]);

  useEffect(() => { const f = () => { const h = readHash(); if (h.join || h.tv) setAsked(h); }; addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  useEffect(() => {
    if (!s.secret) return;
    void sync.start();
    const wake = () => { if (document.visibilityState === 'visible') sync.nudge(); };
    document.addEventListener('visibilitychange', wake); addEventListener('online', wake);
    return () => { document.removeEventListener('visibilitychange', wake); removeEventListener('online', wake); sync.stop(); };
  }, [s.secret]);
  useEffect(() => {
    store.onSaveError = () => toast('Telefonen kunde inte spara. Kolla att det finns ledigt utrymme.');
    // Tells who added what, but stays quiet about what was there before the app was opened.
    const opened = Date.now();
    store.onRemote = (now, before) => {
      if (before || now.k !== 'card' || now.s !== store.get().room.current) return;
      const c = toCard(now);
      if (c.at > Math.max(opened, Date.now() - 60000)) toast(`${c.by || 'Någon'} la upp ${c.kind === 'note' ? 'en anteckning' : cardTitle(c)}`);
    };
    return () => { store.onRemote = () => undefined; };
  }, []);
  useEffect(() => { if (asked.tv && s.secret) { push({ is: 'pair', code: asked.tv }); setAsked({ join: '', tv: '' }); } }, [asked, s.secret]);

  if (!s.ready) return null;
  if (!s.secret) return <><Update /><Start invite={asked.join} onDone={() => setAsked({ join: '', tv: asked.tv })} /><Toasts depth={0} /></>;
  const other = asked.join && asked.join !== s.secret;
  const key = (o: Open, i: number) => i + o.is + ('id' in o ? o.id : '');
  return <div className="app">
    <Header onCases={() => push({ is: 'cases' })} onTv={() => setTab('tv')} />
    <Update />
    <main>
      {!s.current ? <NoCase /> : tab === 'board' ? <BoardView onCard={(id) => push({ is: 'card', id })} onThread={(id) => push({ is: 'thread', id })} onAdd={() => push({ is: 'add' })} />
        : tab === 'cards' ? <CardList onCard={(id) => push({ is: 'card', id })} onAdd={(kind) => push({ is: 'form', kind })} />
          : tab === 'time' ? <TimeList onEvent={(id) => push({ is: 'event', id })} onCard={(id) => push({ is: 'card', id })} /> : <TvPage sync={sync} onMore={() => push({ is: 'more' })} />}
    </main>
    <nav aria-label="Flikar">
      {TABS.slice(0, 2).map((t) => <TabButton key={t.id} t={t} on={tab === t.id} go={() => setTab(t.id)} />)}
      <button className="plus" aria-label="Lägg till" disabled={!s.current} onClick={() => push({ is: 'add' })}><Icon n="plus" /></button>
      {TABS.slice(2).map((t) => <TabButton key={t.id} t={t} on={tab === t.id} go={() => setTab(t.id)} />)}
    </nav>
    {open.map((o, i) => o.is === 'add' ? <AddSheet key={key(o, i)} onClose={pop} onPick={(k) => swap(k === 'event' ? { is: 'event' } : { is: 'form', kind: k })} />
      : o.is === 'cases' ? <Cases key={key(o, i)} onClose={pop} />
        : o.is === 'more' ? <MoreSheet key={key(o, i)} onClose={pop} onLeave={() => { sync.stop(); setOpen([]); setTab('board'); void store.wipe(); }} />
          : o.is === 'card' ? <CardSheet key={key(o, i)} id={o.id} onClose={pop} onEdit={(c) => push({ is: 'form', kind: c.kind, card: c })} onEvent={(id, who) => push({ is: 'event', id, who })} />
            : o.is === 'form' ? <CardForm key={key(o, i)} kind={o.kind} card={o.card} onClose={pop} onSaved={pop} />
              : o.is === 'event' ? <EventForm key={key(o, i)} id={o.id} who={o.who} onClose={pop} />
                : o.is === 'thread' ? <ThreadSheet key={key(o, i)} id={o.id} onClose={pop} />
                  : o.is === 'pair' ? <Sheet key={key(o, i)} title="Anslut en skärm" onClose={pop}><PairBox start={o.code} onDone={pop} /></Sheet> : null)}
    {other && <Sheet title="Byta tavla?" onClose={() => setAsked({ join: '', tv: '' })} foot={<button className="btn main" onClick={() => { const secret = asked.join; sync.stop(); void store.wipe().then(() => store.setIdentity({ secret })).then(() => setAsked({ join: '', tv: '' })); }}>Byt till den nya</button>}><p>Länken går till en annan tavla än den du har. Byter du tas den gamla bort från den här mobilen.</p></Sheet>}
    <Toasts depth={open.length} />
  </div>;
}

const TabButton = ({ t, on, go }: { t: { id: Tab; text: string }; on: boolean; go: () => void }): ReactNode => <button className="tab" aria-current={on ? 'page' : undefined} onClick={go}><Icon n={t.id} /><span>{t.text}</span></button>;

function Header({ onCases, onTv }: { onCases: () => void; onTv: () => void }): ReactNode {
  const s = useSnap(), st = useSyncState(sync), tv = st.peers.some((p) => p.role === 'tv'), n = st.peers.length;
  const text = !st.up ? 'Inte ansluten' : tv ? (n > 1 ? `Tv och ${n - 1} till` : 'Tv ansluten') : n ? `${n + 1} spelare` : 'Bara du';
  return <header className="top"><button className="casename" onClick={onCases} aria-label={'Fall: ' + (s.current ? s.current.name : 'inget') + '. Byt eller skapa nytt'}><b>{s.current ? s.current.name : 'Inget fall'}</b><Icon n="down" /></button>
    <button className={'state' + (st.up ? ' on' : '')} onClick={onTv}>{text}</button></header>;
}

function Update(): ReactNode {
  const waiting = useUpdate();
  return waiting && <div className="update" role="status"><span>Det finns en ny version</span><button onClick={() => activate()}>Uppdatera</button></div>;
}

function NoCase(): ReactNode {
  const [name, setName] = useState('');
  return <div className="page"><div className="emptyboard inpage"><h2>Inget fall är öppet</h2><Field label="Vad heter fallet eller spelet?" value={name} onChange={setName} max={60} /><button className="btn main" disabled={!name.trim()} onClick={() => act.newCase(name)}>Skapa fallet</button></div></div>;
}

function Cases({ onClose }: { onClose: () => void }): ReactNode {
  const s = useSnap(), [name, setName] = useState(''), [title, setTitle] = useState(s.current ? s.current.name : ''), [sure, setSure] = useState('');
  const first = useRef(s.current ? s.current.id : '');
  const close = () => { if (first.current && s.current && s.current.id === first.current && title.trim() && title.trim() !== s.current.name) act.renameCase(first.current, title); onClose(); };
  return <Sheet title="Fall" onClose={close} tall>
    {s.current && <Field label="Öppet nu" value={title} onChange={setTitle} max={60} />}
    <section><h3>Nytt fall</h3><Field label="Vad heter det?" value={name} onChange={setName} max={60} /><button className="btn main" disabled={!name.trim()} onClick={() => { act.newCase(name); toast('Nytt fall på alla skärmar'); onClose(); }}>Börja ett nytt fall</button></section>
    {s.cases.length > 1 && <section><h3>Tidigare fall</h3>{s.cases.filter((c) => !s.current || c.id !== s.current.id).map((c) => <button key={c.id} className="line" onClick={() => { act.openCase(c.id); onClose(); }}><span><b>{c.name}</b><small>{new Date(c.at).toLocaleDateString('sv-SE', { day: 'numeric', month: 'long', year: 'numeric' })}</small></span></button>)}</section>}
    <section className="last"><button className="btn quiet" onClick={() => { addDemo(); onClose(); }}>Lägg in ett exempelfall</button>
      {s.current && <button className="btn danger" onClick={() => { const id = s.current!.id; if (sure !== id) { setSure(id); return; } act.deleteCase(id, sync); toast('Fallet är borttaget'); onClose(); }}>{sure === s.current.id ? 'Tryck igen: fallet tas bort för alla' : 'Ta bort det här fallet'}</button>}</section>
  </Sheet>;
}
