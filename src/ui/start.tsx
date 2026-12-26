// First visit: make a board, or join one.
import { useEffect, useState, type ReactNode } from 'react';
import { isSecret, newCode, newSecret } from '../core/crypt.ts';
import * as act from '../data/actions.ts';
import { addDemo } from '../data/demo.ts';
import { waitForPairing } from '../data/pair.ts';
import { store } from '../data/store.ts';
import type { Card } from '../core/model.ts';
import { MiniCard } from '../shared/board.tsx';
import { Field } from './shell.tsx';

/** The secret in an invite link, wherever it was pasted from. */
export const secretIn = (s: string): string => { const m = /join=([a-z2-9]{24})\b/.exec(s); return m && isSecret(m[1]) ? m[1] : ''; };

const sample = (f: Partial<Card>): Card => ({ id: 'start', kind: 'suspect', name: '', role: '', desc: '', motive: '', alibi: '', cause: '', place: '', day: 1, t: null, status: '', photo: '', crop: null, x: 0, y: 0, num: 0, by: '', at: 0, ...f });
/** What the board looks like, before there is one. */
function Wall(): ReactNode {
  return <div className="startwall" aria-hidden="true">
    <MiniCard scale={0.46} card={sample({ kind: 'victim', name: 'Greven', role: 'Godsägare', t: 1300, cause: 'förgiftad' })} />
    <MiniCard scale={0.46} card={sample({ name: 'Hustrun', status: 'main' })} />
    <MiniCard scale={0.46} n={1} card={sample({ kind: 'clue', name: 'Vinglaset', desc: 'Luktar mandel' })} />
    <svg viewBox="0 0 342 160"><path d="M56 12Q110 44 171 20Q236 46 288 14" /><circle cx="56" cy="12" r="5" /><circle cx="171" cy="20" r="5" /><circle cx="288" cy="14" r="5" /></svg>
  </div>;
}

export function Start({ invite, onDone }: { invite: string; onDone: () => void }): ReactNode {
  const [name, setName] = useState(store.name), [title, setTitle] = useState(''), [join, setJoin] = useState(false);
  const enter = async (secret: string) => { await store.setIdentity({ secret, name: name.trim() }); onDone(); };
  if (invite) return <main className="start"><h1>Du är inbjuden till en crime board</h1>
    <p>Det du lägger in syns direkt för de andra och på tv:n.</p>
    <Field label="Vad heter du?" value={name} onChange={setName} max={30} />
    <button className="btn main" onClick={() => void enter(invite)}>Gå med</button></main>;
  if (join) return <Join name={name} setName={setName} onBack={() => setJoin(false)} onSecret={enter} />;
  const make = async (fill: () => void) => { await store.setIdentity({ secret: newSecret(), name: name.trim() }); fill(); onDone(); };
  return <main className="start"><Wall /><h1>Crime board</h1>
    <p>Samla offer, misstänkta, ledtrådar och tider på en tavla. Den syns på tv:n medan ni spelar, och alla kan lägga in saker från sin egen mobil.</p>
    <Field label="Vad heter du?" value={name} onChange={setName} max={30} />
    <Field label="Vad heter fallet eller spelet?" value={title} onChange={setTitle} max={60} hint="Till exempel Mordet på herrgården" />
    <button className="btn main" onClick={() => void make(() => { act.newCase(title.trim() || 'Fall 1'); })}>Skapa tavlan</button>
    <button className="btn quiet" onClick={() => void make(addDemo)}>Prova med ett exempelfall</button>
    <div className="or"><button className="btn quiet" onClick={() => setJoin(true)}>Gå med i någon annans tavla</button><a className="btn quiet" href="./tv/">Det här är tv:n</a></div>
  </main>;
}

function Join({ name, setName, onBack, onSecret }: { name: string; setName: (n: string) => void; onBack: () => void; onSecret: (s: string) => Promise<void> }): ReactNode {
  const [code] = useState(newCode), [up, setUp] = useState(false), [link, setLink] = useState('');
  useEffect(() => {
    let stop = () => undefined as void, on = true;
    void waitForPairing(code, (s) => { if (on) void onSecret(s); }, (u) => { if (on) setUp(u); }).then((f) => { if (on) stop = f; else f(); });
    return () => { on = false; stop(); };
  }, []);
  const s = secretIn(link);
  return <main className="start"><h1>Gå med</h1>
    <Field label="Vad heter du?" value={name} onChange={setName} max={30} />
    <div className="steps"><p>Be någon som redan har tavlan öppna fliken Tv och skriva in den här koden:</p><p className="bigcode">{code}</p><p className={'state' + (up ? ' on' : '')}>{up ? 'Väntar på att någon skriver in koden' : 'Ansluter'}</p></div>
    <Field label="Eller klistra in inbjudningslänken" value={link} onChange={setLink} max={400} />
    <button className="btn main" disabled={!s} onClick={() => void onSecret(s)}>Gå med via länken</button>
    <button className="btn quiet" onClick={onBack}>Tillbaka</button>
  </main>;
}
