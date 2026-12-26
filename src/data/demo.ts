// An invented case, to try the board and the tv before the real game starts.
import { arrange } from '../core/layout.ts';
import type { Colour, Kind, Status } from '../core/model.ts';
import { store } from './store.ts';
import * as act from './actions.ts';

export function addDemo() {
  act.newCase('Mordet på Granudden (exempel)');
  const id: { [k: string]: string } = {};
  const add = (k: string, kind: Kind, f: { [n: string]: string | number }) => { id[k] = act.addCard(kind, f); };
  add('greve', 'victim', { name: 'Gustaf Ekskär', role: 'Godsägare', t: 21 * 60 + 40, cause: 'förgiftad', place: 'Biblioteket', desc: 'Hittades i fåtöljen med ett glas portvin i handen.' });
  add('vera', 'suspect', { name: 'Vera Ekskär', role: 'Hustru', motive: 'Ärver gården', alibi: 'Säger att hon spelade piano i salongen', status: 'main' as Status });
  add('otto', 'suspect', { name: 'Otto Lind', role: 'Trädgårdsmästare', motive: 'Fick sparken samma dag', alibi: 'Var i växthuset' });
  add('sigrid', 'suspect', { name: 'Dr Sigrid Palm', role: 'Husläkare', motive: 'Gustaf visste om hennes skulder', alibi: 'Inget' });
  add('axel', 'suspect', { name: 'Axel Ekskär', role: 'Brorson', motive: 'Behövde pengar', alibi: 'Satt på tåget, biljetten stämmer', status: 'cleared' as Status });
  add('ester', 'witness', { name: 'Ester', role: 'Husa', desc: 'Hörde någon gå i trappan strax före tio.' });
  add('glas', 'clue', { name: 'Portvinsglas', desc: 'Luktar bittermandel' });
  add('brev', 'clue', { name: 'Bränt brev', desc: 'Bara ordet ”skulden” går att läsa' });
  add('nyckel', 'clue', { name: 'Nyckel till växthuset', desc: 'Låg under mattan' });
  add('bib', 'place', { name: 'Biblioteket', desc: 'Dörren var låst inifrån' });
  add('hus', 'place', { name: 'Växthuset' });
  add('not', 'note', { desc: 'Vem hällde upp portvinet? Fråga Ester igen.' });
  const thread = (a: string, b: string, label = '', colour: Colour = 'red') => act.addThread(id[a], id[b], label, colour);
  thread('greve', 'vera', 'Gifta', 'white'); thread('greve', 'glas'); thread('sigrid', 'brev', 'Hennes handstil?'); thread('otto', 'nyckel'); thread('greve', 'bib', '', 'yellow'); thread('ester', 'vera', 'Säger emot henne', 'blue');
  const t = (h: number, m: number) => h * 60 + m;
  const ev = (a: number, b: number | null, text: string, who: string[], place: string, src = '') => act.saveEvent(null, { day: 1, t: a, t2: b, text, who: who.map((w) => id[w]), place, src: src ? id[src] : '' });
  ev(t(19, 0), t(20, 30), 'Middag', ['greve', 'vera', 'sigrid'], 'Matsalen');
  ev(t(20, 45), null, 'Bråkar om uppsägningen', ['greve', 'otto'], 'Växthuset', 'ester');
  ev(t(21, 0), t(22, 0), 'Spelar piano', ['vera'], 'Salongen', 'vera');
  ev(t(21, 30), null, 'Syns i trappan', ['vera'], 'Hallen', 'ester');
  ev(t(21, 15), null, 'Hämtar portvin', ['sigrid'], 'Köket');
  ev(t(22, 10), null, 'Hittar kroppen', ['ester'], 'Biblioteket');
  const s = store.get(), pos = arrange(s.cards, s.threads);
  for (const c of s.cards) act.moveCard(c.id, pos[c.id].x, pos[c.id].y);
}
