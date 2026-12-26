// Drawings that stand in for photos, and the marks made with a red pen.
import type { ReactNode } from 'react';
import type { Kind, Status } from '../core/model.ts';

const seed = (id: string): (() => number) => { let h = 7; for (let i = 0; i < id.length; i++) h = (h * 33 + id.charCodeAt(i)) % 2147483647; return () => { h = (h * 48271) % 2147483647; return h / 2147483647; }; };
const n = (v: number) => Math.round(v * 10) / 10;

/** A made-up piece of map: a river, streets and houses, always the same for the same card. */
function Map({ id }: { id: string }): ReactNode {
  const r = seed(id), a = 20 + r() * 60, b = 90 + r() * 80, river = `M-10 ${n(a)}C60 ${n(a + 50 * r())} 120 ${n(b - 70)} 230 ${n(b)}`;
  const tilt = -18 + r() * 36, houses: ReactNode[] = [];
  for (let i = 0; i < 26; i++) houses.push(<rect key={i} x={n(-20 + (i % 7) * 40 + r() * 10)} y={n(-6 + Math.floor(i / 7) * 52 + r() * 12)} width={n(12 + r() * 14)} height={n(10 + r() * 16)} />);
  return <svg className="stand map" viewBox="0 0 220 184" aria-hidden="true">
    <g transform={`rotate(${n(tilt)} 110 92)`}><g className="house">{houses}</g><path className="street" d="M-60 40H280M-60 92H280M-60 144H280M26 -60V250M106 -60V250M186 -60V250" /></g>
    <path className="river" d={river} /><path className="street big" d={`M${n(60 + r() * 90)} -10L${n(50 + r() * 110)} 200`} />
    <path className="spot" d="M110 124c-22-28-32-40-32-56a32 32 0 0 1 64 0c0 16-10 28-32 56zm0-44a12 12 0 1 0 0-24 12 12 0 0 0 0 24z" fillRule="evenodd" />
  </svg>;
}

const BODY = 'M108 62 112 108M108 66 72 80 56 48M108 66 148 88 182 74M112 108 84 136 92 168M112 108 148 130 184 158';
const LINES = [30, 60, 90, 120, 150];
/** What a card shows until it has a photo. */
export function Stand({ kind, id = '' }: { kind: Kind; id?: string }): ReactNode {
  if (kind === 'place') return <Map id={id} />;
  if (kind === 'victim') return <svg className="stand chalk" viewBox="0 0 220 184" aria-hidden="true"><g className="out"><path d={BODY} /><circle cx="106" cy="36" r="12" /></g><g className="in"><path d={BODY} /><circle cx="106" cy="36" r="12" /></g></svg>;
  if (kind === 'clue') return <svg className="stand print" viewBox="0 0 220 184" aria-hidden="true"><g transform="rotate(-14 110 92)">
    <path d="M110 30c-34 0-54 24-54 58 0 18 3 30-3 48M110 46c-24 0-38 18-38 42 0 22 3 38-4 60M110 62c-15 0-23 11-23 27 0 26 1 44-6 66M110 78c-6 0-8 5-8 12 0 28-1 46-7 70M118 80c3 26 2 50-4 78M110 30c34 0 54 24 54 60 0 12 0 20-2 30M126 50c14 7 22 20 22 40 0 22-2 38-6 54M124 66c6 6 9 14 9 26 0 24-1 42-5 62" /></g></svg>;
  return <svg className={'stand ' + kind} viewBox="0 0 220 184" aria-hidden="true">
    {kind === 'suspect' && <g className="height">{LINES.map((y, i) => <path key={y} d={`M0 ${y}H${i % 2 ? 16 : 220}M${i % 2 ? 204 : 220} ${y}H220`} />)}</g>}
    <circle cx="110" cy="76" r="35" /><path d="M36 188c4-46 34-66 74-66s70 20 74 66z" />
  </svg>;
}

/** Circled when under suspicion, crossed out when cleared: what a red pen does on a photo. */
export function Mark({ status }: { status: Status }): ReactNode {
  if (status === 'main' || status === 'killer') return <svg className="mark" viewBox="0 0 220 184" aria-hidden="true"><path d="M176 40C146 8 74 6 44 44c-28 38-18 98 34 118 54 20 112-10 118-66 4-42-34-80-92-80-18 0-34 5-48 13" /></svg>;
  if (status === 'cleared') return <svg className="mark" viewBox="0 0 220 184" aria-hidden="true"><path d="M30 22c44 40 98 92 158 142M190 18C140 64 92 104 28 166" /></svg>;
  return null;
}
