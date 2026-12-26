// Small building blocks: sheets, fields, messages.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './icons.tsx';

export function Sheet({ title, onClose, children, foot, tall, hero }: { title: string; onClose: () => void; children: ReactNode; foot?: ReactNode; tall?: boolean; hero?: ReactNode }): ReactNode {
  const ref = useRef<HTMLDialogElement | null>(null);
  useEffect(() => { const d = ref.current; if (d && !d.open) d.showModal(); }, []);
  return <dialog ref={ref} className={'sheet' + (tall ? ' tall' : '')} aria-label={title} onCancel={(e: Event) => { e.preventDefault(); onClose(); }}
    onClick={(e: MouseEvent) => { if (e.target === ref.current) onClose(); }}>
    <div className="inner">
      {!hero && <header><h2>{title}</h2><button className="round" aria-label="Stäng" onClick={onClose}><Icon n="close" /></button></header>}
      <div className="body">{hero}{children}</div>
      {hero && <button className="round float" aria-label="Stäng" onClick={onClose}><Icon n="close" /></button>}
      {foot && <footer>{foot}</footer>}
    </div>
  </dialog>;
}

export function Field({ label, value, onChange, area, max = 200, hint, auto }: { label: string; value: string; onChange: (v: string) => void; area?: boolean; max?: number; hint?: string; auto?: boolean }): ReactNode {
  const ref = useRef<HTMLTextAreaElement | null>(null);
  // The box grows with the text, so nothing has to be scrolled inside a small field.
  useEffect(() => { const t = ref.current; if (t) { t.style.height = 'auto'; t.style.height = t.scrollHeight + 2 + 'px'; } }, [value]);
  const p = { value, maxLength: max, placeholder: hint || '', onChange: (e: { target: HTMLInputElement }) => onChange(e.target.value), autoCapitalize: 'sentences', autoComplete: 'off', autoFocus: auto };
  return <label className="field"><span>{label}</span>{area ? <textarea ref={ref} rows={3} {...p} /> : <input type="text" enterKeyHint="done" {...p} />}</label>;
}

export function Chips<T extends string>({ label, options, value, onPick }: { label?: string; options: { id: T; text: string }[]; value: T[]; onPick: (id: T) => void }): ReactNode {
  return <div className="field" role="group" aria-label={label}>{label && <span>{label}</span>}<div className="chips">
    {options.map((o) => <button type="button" key={o.id} className="chip" aria-pressed={value.indexOf(o.id) >= 0} onClick={() => onPick(o.id)}>{o.text}</button>)}
  </div></div>;
}

export function Segments<T extends string>({ label, options, value, onPick }: { label: string; options: { id: T; text: string }[]; value: T; onPick: (id: T) => void }): ReactNode {
  return <div className="segments" role="radiogroup" aria-label={label}>{options.map((o) => <button type="button" role="radio" aria-checked={o.id === value} key={o.id} onClick={() => onPick(o.id)}>{o.text}</button>)}</div>;
}

export interface Toast { text: string; undo?: () => void; n: number }
let show: (t: Toast | null) => void = () => undefined;
let count = 0;
export const toast = (text: string, undo?: () => void) => show({ text, undo, n: ++count });
/** Everything outside an open sheet is out of reach, so the message moves into the topmost one. */
export function Toasts({ depth }: { depth: number }): ReactNode {
  const [t, set] = useState<Toast | null>(null);
  const [host, setHost] = useState<Element>(document.body);
  useEffect(() => { const d = document.querySelectorAll('dialog[open]'); setHost(d.length ? d[d.length - 1] : document.body); }, [t, depth]);
  show = set;
  useEffect(() => { if (!t) return; const id = setTimeout(() => set(null), t.undo ? 6500 : 3200); return () => clearTimeout(id); }, [t]);
  return createPortal(<div className="toasts" role="status">{t && <div className="toast" key={t.n}><span>{t.text}</span>{t.undo && <button onClick={() => { t.undo!(); set(null); }}>Ångra</button>}</div>}</div>, host);
}
