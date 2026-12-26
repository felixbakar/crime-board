// Adding and changing cards, events and threads.
import { useState, type ReactNode } from 'react';
import { cardTitle, COLOURS, isPerson, KIND_NAME, KINDS, type Card, type Colour, type Crop, type Kind, type Status } from '../core/model.ts';
import { clock, parseClock } from '../core/timeline.ts';
import * as act from '../data/actions.ts';
import { store } from '../data/store.ts';
import { MiniCard } from '../shared/board.tsx';
import { useSnap } from '../shared/hooks.ts';
import { Icon } from './icons.tsx';
import { PhotoField } from './photo.tsx';
import { Chips, Field, Segments, Sheet, toast } from './shell.tsx';

const blank = (kind: Kind): Card => ({ id: 'k' + kind, kind, name: KIND_NAME[kind], role: kind === 'suspect' ? 'Motiv och alibi' : kind === 'witness' ? 'Vad säger hen?' : '', desc: kind === 'witness' ? 'Jag hörde steg' : kind === 'note' ? 'Vad undrar ni?' : kind === 'place' ? 'Rum eller hus' : kind === 'clue' ? 'Bevis med nummer' : '', motive: '', alibi: '', cause: '', place: '', day: 1, t: kind === 'victim' ? 1300 : null, status: '', photo: '', crop: null, x: 0, y: 0, num: 0, by: '', at: 0 });

export function AddSheet({ onClose, onPick }: { onClose: () => void; onPick: (k: Kind | 'event') => void }): ReactNode {
  return <Sheet title="Lägg till" onClose={onClose}>
    <div className="kinds">
      {KINDS.map((k) => <button key={k} className="kind" onClick={() => onPick(k)}><MiniCard card={blank(k)} n={1} scale={0.38} /><b>{KIND_NAME[k]}</b></button>)}
      <button className="kind time" onClick={() => onPick('event')}><Icon n="time" /><span><b>Tidpunkt</b><small>Något som hände, och vilka som var med</small></span></button>
    </div>
  </Sheet>;
}

/** A time field that also shows which day, but only when the case spans several. */
function When({ label, t, day, onT, onDay }: { label: string; t: number | null; day: number; onT: (t: number | null) => void; onDay?: (d: number) => void }): ReactNode {
  return <div className="when"><label className="field"><span>{label}</span><input type="time" value={t === null ? '' : clock(t)} onChange={(e: { target: HTMLInputElement }) => onT(parseClock(e.target.value))} /></label>
    {onDay && <label className="field"><span>Dag</span><select value={day} onChange={(e: { target: HTMLSelectElement }) => onDay(+e.target.value)}>{[1, 2, 3, 4, 5, 6, 7].map((d) => <option key={d} value={d}>{'Dag ' + d}</option>)}</select></label>}
  </div>;
}

/** Places that are already named, so that the same room is always spelled the same way. */
function usePlaces(): string[] {
  const s = useSnap(), out: string[] = [];
  for (const p of [...s.cards.filter((c) => c.kind === 'place').map((c) => c.name), ...s.events.map((e) => e.place), ...s.cards.map((c) => c.place)]) if (p && out.every((o) => o.toLowerCase() !== p.toLowerCase())) out.push(p);
  return out;
}
function Place({ value, onChange }: { value: string; onChange: (v: string) => void }): ReactNode {
  const places = usePlaces().filter((p) => p !== value).slice(0, 8);
  return <><Field label="Plats" value={value} onChange={onChange} max={80} hint="Till exempel biblioteket" />
    {places.length > 0 && <div className="chips under">{places.map((p) => <button type="button" className="chip" key={p} onClick={() => onChange(p)}>{p}</button>)}</div>}</>;
}

export function CardForm({ card, kind: first, onClose, onSaved }: { card?: Card; kind: Kind; onClose: () => void; onSaved: (id: string) => void }): ReactNode {
  const s = useSnap();
  const [f, set] = useState(() => ({
    kind: first, name: card?.name ?? '', role: card?.role ?? '', desc: card?.desc ?? '', motive: card?.motive ?? '', alibi: card?.alibi ?? '', cause: card?.cause ?? '', place: card?.place ?? '',
    day: card?.day ?? Math.max(1, ...s.cards.map((c) => c.day), ...s.events.map((e) => e.day)), t: card?.t ?? null as number | null, photo: card?.photo ?? '', crop: card?.crop ?? null as Crop | null,
  }));
  const on = <K extends keyof typeof f>(k: K) => (v: (typeof f)[K]) => set((o) => ({ ...o, [k]: v }));
  const k = f.kind, filled = [f.name, f.role, f.desc, f.motive, f.alibi, f.cause, f.photo].some(Boolean) || f.t !== null;
  const save = () => {
    const v = { ...f, name: f.name.trim(), role: f.role.trim(), desc: f.desc.trim(), motive: f.motive.trim(), alibi: f.alibi.trim(), cause: f.cause.trim(), place: f.place.trim(), crop: f.crop ? { ...f.crop } : null };
    const id = card ? (act.editCard(card.id, v), card.id) : act.addCard(k, v);
    toast(card ? 'Sparat' : `${KIND_NAME[k]} uppe på tavlan`);
    onSaved(id);
  };
  return <Sheet title={card ? 'Ändra' : KIND_NAME[k]} onClose={onClose} tall foot={<button className="btn main" disabled={!filled} onClick={save}>{card ? 'Spara' : 'Sätt upp på tavlan'}</button>}>
    {card && <Chips label="Vad är det här?" options={KINDS.filter((x) => isPerson(x) === isPerson(k)).map((x) => ({ id: x, text: KIND_NAME[x] }))} value={[k]} onPick={on('kind')} />}
    {k !== 'note' && <PhotoField photo={f.photo} crop={f.crop} onChange={(photo, crop) => set((o) => ({ ...o, photo, crop }))} />}
    <Field label={isPerson(k) ? 'Namn' : 'Rubrik'} value={f.name} onChange={on('name')} max={60} hint={k === 'clue' ? 'Till exempel blodig brevkniv' : k === 'place' ? 'Till exempel biblioteket' : ''} />
    {k === 'victim' && <>
      <When label="Dog klockan" t={f.t} day={f.day} onT={on('t')} onDay={on('day')} />
      <Field label="Dödsorsak" value={f.cause} onChange={on('cause')} max={80} hint="Till exempel förgiftad" />
      <Place value={f.place} onChange={on('place')} />
    </>}
    {isPerson(k) && <Field label={k === 'victim' ? 'Vem var det?' : 'Vem är det?'} value={f.role} onChange={on('role')} max={80} hint={k === 'victim' ? 'Yrke eller roll' : 'Yrke, eller relation till offret'} />}
    {k === 'suspect' && <><Field label="Motiv" area value={f.motive} onChange={on('motive')} max={600} /><Field label="Alibi" area value={f.alibi} onChange={on('alibi')} max={600} /></>}
    <Field label={k === 'witness' ? 'Vad har hen sett eller hört?' : k === 'note' ? 'Text' : 'Beskrivning'} area value={f.desc} onChange={on('desc')} max={3000} />
  </Sheet>;
}

export function EventForm({ id, who, onClose }: { id?: string; who?: string; onClose: () => void }): ReactNode {
  const s = useSnap(), e = s.events.filter((x) => x.id === id)[0];
  const people = s.cards.filter((c) => isPerson(c.kind));
  const [f, set] = useState(() => e ? { day: e.day, t: e.t, t2: e.t2, text: e.text, who: e.who, place: e.place, src: e.src }
    : { day: Math.max(1, ...s.events.map((x) => x.day), ...s.cards.map((c) => c.day)), t: null as number | null, t2: null as number | null, text: '', who: who ? [who] : [], place: '', src: '' });
  const on = <K extends keyof typeof f>(k: K) => (v: (typeof f)[K]) => set((o) => ({ ...o, [k]: v }));
  const ok = f.text.trim() || (f.t !== null && (f.who.length > 0 || f.place.trim()));
  const remove = () => { const undo = act.removeEvent(id!); toast('Tidpunkten är borttagen', undo); onClose(); };
  return <Sheet title={e ? 'Ändra tidpunkt' : 'Tidpunkt'} onClose={onClose} tall foot={<button className="btn main" disabled={!ok} onClick={() => { act.saveEvent(id ?? null, { ...f, text: f.text.trim(), place: f.place.trim() }); toast(e ? 'Sparat' : 'Tidpunkten ligger i tidslinjen'); onClose(); }}>{e ? 'Spara' : 'Lägg i tidslinjen'}</button>}>
    <When label="Klockan" t={f.t} day={f.day} onT={on('t')} onDay={on('day')} />
    <When label="Till (om det varade)" t={f.t2} day={f.day} onT={on('t2')} />
    <Field label="Vad hände?" area value={f.text} onChange={on('text')} max={400} hint="Till exempel hördes ett skrik" />
    {people.length > 0 && <Chips label="Vilka var med?" options={people.map((c) => ({ id: c.id, text: cardTitle(c) }))} value={f.who} onPick={(p) => set((o) => ({ ...o, who: o.who.indexOf(p) >= 0 ? o.who.filter((x) => x !== p) : [...o.who, p] }))} />}
    <Place value={f.place} onChange={on('place')} />
    {people.length > 0 && <Chips label="Vem säger det?" options={people.filter((c) => c.kind !== 'victim').map((c) => ({ id: c.id, text: cardTitle(c) }))} value={f.src ? [f.src] : []} onPick={(p) => on('src')(f.src === p ? '' : p)} />}
    {e && <button className="btn danger" onClick={remove}>Ta bort tidpunkten</button>}
  </Sheet>;
}

const COLOUR_NAME: { [c in Colour]: string } = { red: 'Röd', white: 'Vit', yellow: 'Gul', blue: 'Blå' };
export function ThreadSheet({ id, onClose }: { id: string; onClose: () => void }): ReactNode {
  const s = useSnap(), t = s.threads.filter((x) => x.id === id)[0];
  const [label, setLabel] = useState(t ? t.label : '');
  if (!t) return null;
  const close = () => { if (label.trim() !== t.label) act.editThread(id, { label: label.trim() }); onClose(); };
  return <Sheet title={`${cardTitle(s.byId[t.a])} och ${cardTitle(s.byId[t.b])}`} onClose={close} foot={<button className="btn main" onClick={close}>Klar</button>}>
    <Field label="Hur hänger de ihop?" value={label} onChange={setLabel} max={60} hint="Till exempel syskon, var ovänner" />
    <div className="chips under">{['Känner varandra', 'Familj', 'Ovänner', 'Kärlek', 'Pengar', 'Bevis'].map((x) => <button key={x} className="chip" onClick={() => setLabel(x)}>{x}</button>)}</div>
    <div className="field"><span>Trådens färg</span><div className="swatches">{COLOURS.map((c) => <button key={c} className={'swatch c-' + c} aria-label={COLOUR_NAME[c]} aria-pressed={t.colour === c} onClick={() => act.editThread(id, { colour: c })} />)}</div></div>
    <button className="btn danger" onClick={() => { const undo = act.removeThread(id); toast('Tråden är borttagen', undo); onClose(); }}>Ta bort tråden</button>
  </Sheet>;
}

export const STATUS: { id: Status; text: string }[] = [{ id: '', text: 'Misstänkt' }, { id: 'main', text: 'Huvudmisstänkt' }, { id: 'cleared', text: 'Avskriven' }];
export function StatusPicker({ card }: { card: Card }): ReactNode {
  return <Segments label="Status" options={STATUS} value={card.status === 'killer' ? 'main' : card.status} onPick={(status) => { act.editCard(card.id, { status }); if (store.get().room.reveal === card.id) act.room({ reveal: '' }); }} />;
}
