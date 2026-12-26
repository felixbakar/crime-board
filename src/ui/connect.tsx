// The tv as seen from the phone: what it shows, how to connect it, and inviting the other player.
import { useMemo, useState, type ReactNode } from 'react';
import { cleanCode } from '../core/crypt.ts';
import { cardTitle, type TvMode } from '../core/model.ts';
import { makeQr, qrPath } from '../core/qr-make.ts';
import * as act from '../data/actions.ts';
import { makeBackup, restoreBackup } from '../data/backup.ts';
import { answerPairing } from '../data/pair.ts';
import { store } from '../data/store.ts';
import type { Sync } from '../data/sync.ts';
import { useSnap, useSyncState } from '../shared/hooks.ts';
import { Icon } from './icons.tsx';
import { Field, Segments, Sheet, toast } from './shell.tsx';

export const home = (): string => location.origin + location.pathname.replace(/[^/]*$/, '');
export const tvAddress = (): string => (home() + 'tv').replace(/^https?:\/\//, '');

export function Qr({ text, label }: { text: string; label: string }): ReactNode {
  const q = useMemo(() => makeQr(text), [text]);
  return q && <svg className="qr" role="img" aria-label={label} viewBox={`-3 -3 ${q.dim + 6} ${q.dim + 6}`}><rect x="-3" y="-3" width={q.dim + 6} height={q.dim + 6} fill="#fff" /><path d={qrPath(q)} fill="#000" /></svg>;
}

export function PairBox({ start = '', onDone }: { start?: string; onDone?: () => void }): ReactNode {
  const [code, setCode] = useState(start), [busy, setBusy] = useState(false), [bad, setBad] = useState('');
  const go = async () => {
    setBusy(true); setBad('');
    try { await answerPairing(code, store.get().secret); setCode(''); toast('Ansluten. Tavlan dyker upp på skärmen.'); if (onDone) onDone(); }
    catch { setBad('Ingen skärm svarade på den koden. Kolla att koden stämmer och att båda har internet.'); }
    setBusy(false);
  };
  return <form className="pair" onSubmit={(e: Event) => { e.preventDefault(); if (code.length === 5 && !busy) void go(); }}>
    <label className="field"><span>Koden som syns på skärmen</span><input className="code" value={code} maxLength={9} autoCapitalize="characters" autoCorrect="off" spellCheck={false} autoComplete="off" onChange={(e: { target: HTMLInputElement }) => { setCode(cleanCode(e.target.value)); setBad(''); }} /></label>
    <button className="btn main" disabled={code.length !== 5 || busy}>{busy ? 'Söker efter skärmen' : 'Anslut'}</button>
    {bad && <p className="bad" role="alert">{bad}</p>}
  </form>;
}

const MODES: { id: TvMode; text: string }[] = [{ id: 'board', text: 'Tavlan' }, { id: 'suspects', text: 'Misstänkta' }, { id: 'time', text: 'Tidslinjen' }];

export function TvPage({ sync, onMore }: { sync: Sync; onMore: () => void }): ReactNode {
  const s = useSnap(), st = useSyncState(sync), tvs = st.peers.filter((p) => p.role === 'tv'), people = st.peers.filter((p) => p.role === 'phone');
  const [adding, setAdding] = useState(false), [invite, setInvite] = useState(false);
  const link = home() + '#join=' + s.secret, focus = s.byId[s.room.focus], reveal = s.byId[s.room.reveal];
  const share = async () => {
    if (navigator.share) { try { await navigator.share({ title: 'Crime board', text: 'Häng med på vår crime board', url: link }); return; } catch (e) { if ((e as Error).name === 'AbortError') return; } }
    try { await navigator.clipboard.writeText(link); toast('Länken är kopierad'); } catch { setInvite(true); }
  };
  return <div className="page">
    <section className="group"><header><h2>Det här visar tv:n</h2></header>
      <Segments label="Tv:n visar" options={MODES} value={focus || reveal ? ('' as TvMode) : s.room.mode} onPick={act.tvMode} />
      {(focus || reveal) && <p className="showing"><span>{reveal ? 'Mördaren' : 'Närbild'}: <b>{cardTitle(reveal || focus)}</b></span><button className="btn quiet" onClick={() => act.room({ focus: '', reveal: '' })}>Tillbaka</button></p>}
    </section>
    <section className="group"><header><h2>Tv</h2></header>
      {tvs.length > 0 && <p className="state on">{tvs.length === 1 ? 'Tv:n är ansluten' : `${tvs.length} skärmar är anslutna`}</p>}
      {tvs.length > 0 && !adding ? <button className="btn quiet" onClick={() => setAdding(true)}>Anslut en skärm till</button> : <div className="steps">
        <p>Öppna webbläsaren på tv:n och gå till</p><p className="address">{tvAddress()}</p>
        <PairBox onDone={() => setAdding(false)} />
      </div>}
    </section>
    <section className="group"><header><h2>Spelare</h2></header>
      <p className="state on">{s.name || 'Du'} (den här mobilen)</p>
      {people.map((p) => <p key={p.dev} className="state on">{p.name || 'Någon'}</p>)}
      <div className="row"><button className="btn main" onClick={share}><Icon n="share" /><span>Bjud in med länk</span></button><button className="btn quiet" onClick={() => setInvite(true)}>Visa QR-kod</button></div>
    </section>
    <button className="btn quiet wide" onClick={onMore}>Namn, säkerhetskopia och annat</button>
    {invite && <Sheet title="Bjud in" onClose={() => setInvite(false)}><p>Rikta den andra mobilens kamera mot koden. Alla som har länken kan se och ändra tavlan.</p><Qr text={link} label="QR-kod med inbjudan" /></Sheet>}
  </div>;
}

export function MoreSheet({ onClose, onLeave }: { onClose: () => void; onLeave: () => void }): ReactNode {
  const s = useSnap(), [name, setName] = useState(s.name), [sure, setSure] = useState(false);
  const save = async () => {
    const blob = await makeBackup(store), file = new File([blob], `crime-board-${new Date().toISOString().slice(0, 10)}.json`, { type: 'application/json' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) { try { await navigator.share({ files: [file] }); return; } catch (e) { if ((e as Error).name === 'AbortError') return; } }
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = file.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  };
  const load = async (e: { target: HTMLInputElement }) => {
    const f = e.target.files && e.target.files[0]; e.target.value = '';
    if (!f) return;
    try { await restoreBackup(store, await f.text()); toast('Säkerhetskopian är inläst'); onClose(); } catch { toast('Filen är ingen säkerhetskopia från Crime board'); }
  };
  const close = () => { if (name.trim() !== s.name) void store.setIdentity({ name: name.trim() }); onClose(); };
  return <Sheet title="Inställningar" onClose={close} tall>
    <Field label="Ditt namn" value={name} onChange={setName} max={30} />
    <section><h3>Säkerhetskopia</h3><p>En fil med alla fall och foton. När du läser in den fylls det på, inget skrivs över.</p>
      <div className="row"><button className="btn quiet" onClick={save}>Spara en fil</button><label className="btn quiet"><span>Läs in en fil</span><input type="file" accept=".json,application/json" onChange={load} /></label></div></section>
    <section><h3>Ha den som en app</h3><p>I Safari: tryck på Dela och sedan Lägg till på hemskärmen. Appen på hemskärmen börjar tom, så välj Gå med där och anslut den med koden den visar.</p></section>
    <section><h3>Så sparas det</h3><p>Allt ligger i era telefoner. För att nå de andra skärmarna går det krypterat genom öppna gratisservrar, som inte kan läsa det.</p></section>
    <section><button className="btn danger" onClick={() => (sure ? onLeave() : setSure(true))}>{sure ? 'Tryck igen: allt tas bort från den här mobilen' : 'Lämna tavlan'}</button><p className="by">Version {__VERSION__}</p></section>
  </Sheet>;
}
