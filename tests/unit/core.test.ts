import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Clock, merge, parseEnt, stamp, type Ent } from '../../src/core/doc.ts';
import { arrange, bounds, CARD_H, CARD_W, CELL_H, CELL_W, curve, freeSpot, type Pt } from '../../src/core/layout.ts';
import { clueNumbers, threadId, toCard, type Card, type Kind } from '../../src/core/model.ts';
import { clashes, clock, moments, parseClock, span } from '../../src/core/timeline.ts';
import { encodePublish, encodeSubscribe, Reader } from '../../src/core/mqtt.ts';
import { cleanCode, isSecret, newCode, newSecret, openRoom, pairKeys, publicKey, seal, sealSecret, unseal, unsealSecret, utf8 } from '../../src/core/crypt.ts';
import { makeQr } from '../../src/core/qr-make.ts';
import { cover } from '../../src/data/photos.ts';

const ent = (f: Ent['f']): Ent => ({ i: 'a', s: 'c', k: 'card', f });
const card = (id: string, kind: Kind, more: Partial<Card> = {}): Card => ({ ...toCard({ i: id, s: 'c', k: 'card', f: {} }), id, kind, ...more });

test('two devices end up the same whatever order changes arrive in', () => {
  const a = ent({ name: ['Blom', 5, 'x'], role: ['kock', 1, 'x'] }), b = ent({ name: ['Fru Blom', 6, 'y'], desc: ['hatt', 2, 'y'] }), c = ent({ name: ['Fröken Blom', 6, 'z'] });
  const one = merge(merge(a, b), c), two = merge(merge(c, b), a);
  assert.equal(stamp(one), stamp(two));
  assert.equal(one.f.name[0], 'Fröken Blom');
  assert.equal(one.f.role[0], 'kock');
  assert.equal(merge(one, a), one);
});

test('the clock never goes backwards and ignores absurd times', () => {
  const c = new Clock(), t = c.tick();
  assert.ok(c.tick() > t);
  c.see(Date.now() + 5000);
  assert.ok(c.tick() > Date.now() + 4000);
  c.see(Date.now() + 9e8);
  assert.ok(c.tick() < Date.now() + 9e8);
});

test('records from outside are checked', () => {
  assert.ok(parseEnt(ent({ name: ['x', 1, 'd'], who: [['a', 'b'], 1, 'd'], crop: [{ x: 0, y: 0 }, 1, 'd'] })));
  for (const bad of [null, 3, {}, { i: '../x', s: 'c', k: 'card', f: {} }, ent({ name: ['x', 1] as never }), ent({ name: [{ a: { b: 1 } } as never, 1, 'd'] }), ent({ name: ['x'.repeat(9000), 1, 'd'] })]) assert.equal(parseEnt(bad), null);
});

test('clue numbers stay put and never repeat', () => {
  const n = clueNumbers([card('a', 'clue', { num: 1, at: 1 }), card('b', 'clue', { num: 2, at: 3 }), card('c', 'clue', { num: 2, at: 2 }), card('d', 'clue', { num: 5, at: 4 }), card('p', 'suspect')]);
  assert.deepEqual(n, { a: 1, c: 2, b: 3, d: 5 });
  assert.equal(threadId('q', 'b'), threadId('b', 'q'));
});

test('times are read the way people write them', () => {
  for (const [s, t] of [['21:05', 1265], ['21.05', 1265], ['2105', 1265], ['905', 545], ['9', 540], [' 0:00 ', 0]] as const) assert.equal(parseClock(s), t, s);
  for (const s of ['', '25', '21:75', 'nio', '12345']) assert.equal(parseClock(s), null, s);
  assert.equal(clock(1265), '21:05');
});

test('events are put in order, with the death among them', () => {
  const ev = (id: string, day: number, t: number | null, more = {}) => ({ id, day, t, t2: null, text: id, who: [], place: '', src: '', at: 0, ...more });
  const list = moments([ev('late', 1, 1380), ev('early', 1, 60), ev('unknown', 1, null), ev('next', 2, 30)], [card('v', 'victim', { name: 'Greven', t: 1300 })]);
  assert.deepEqual(list.map((m) => m.id), ['early', 'v', 'late', 'unknown', 'next']);
  assert.equal(list[1].text, 'Greven dör');
  assert.deepEqual(span([ev('a', 1, 1265), ev('b', 1, 1390)].map((e) => ({ ...e, death: false }))), { from: 1260, to: 1440, step: 30 });
  assert.equal(span([]), null);
});

test('one person in two places at once is a clash', () => {
  const ev = (id: string, t: number, t2: number | null, place: string, who = ['p']) => ({ id, day: 1, t, t2, text: '', who, place, src: '', at: 0 });
  const found = (...e: ReturnType<typeof ev>[]) => clashes(moments(e, [])).length;
  assert.equal(found(ev('a', 1260, 1320, 'Köket'), ev('b', 1290, null, 'Biblioteket')), 1);
  assert.equal(found(ev('a', 1260, 1320, 'Köket'), ev('b', 1290, null, ' köket ')), 0);
  assert.equal(found(ev('a', 1260, 1320, 'Köket'), ev('b', 1320, 1330, 'Hallen')), 0);
  assert.equal(found(ev('a', 1290, null, 'Köket'), ev('b', 1290, null, 'Hallen')), 1);
  assert.equal(found(ev('a', 1290, null, 'Köket'), ev('b', 1290, null, 'Hallen', ['q'])), 0);
  assert.equal(found(ev('a', 1290, null, 'Köket'), ev('b', 1290, null, '')), 0);
});

const apart = (list: Pt[]) => list.every((a, i) => list.every((b, j) => i === j || Math.abs(a.x - b.x) >= CARD_W || Math.abs(a.y - b.y) >= CARD_H));

test('new cards get free places and tidying keeps them apart', () => {
  const kinds: Kind[] = ['victim', 'suspect', 'suspect', 'clue', 'witness', 'place', 'suspect', 'note', 'clue', 'clue', 'suspect', 'witness', 'place', 'clue', 'suspect', 'victim', 'clue', 'note'];
  const cards: Card[] = [];
  kinds.forEach((k, i) => cards.push(card('c' + i, k, { ...freeSpot(k, cards), at: i })));
  assert.ok(apart(cards));
  assert.deepEqual([cards[0].x, cards[0].y].map(Math.abs), [0, 0]);
  const b = bounds(cards);
  assert.ok(b.w / b.h > 1.1 && b.w / b.h < 3.2, `shape ${b.w / b.h}`);
  for (let n = 1; n <= 30; n++) {
    const some = Array.from({ length: n }, (_, i) => card('k' + i, kinds[i % kinds.length], { at: i }));
    const pos = arrange(some, [{ id: 't', a: 'k0', b: 'k' + (n - 1), label: '', colour: 'red', at: 0 }]);
    assert.equal(Object.keys(pos).length, n);
    assert.ok(apart(Object.values(pos)), 'n=' + n);
  }
});

test('a thread label avoids the cards when it can', () => {
  const a = { x: 0, y: 0 }, b = { x: 900, y: 0 }, c = { x: 450, y: -130 };
  const m = curve(a, b, [a, b, c]).mid;
  assert.ok([a, b, c].every((k) => Math.abs(k.x - m.x) > CARD_W / 2 || Math.abs(k.y - m.y) > CARD_H / 2));
});

test('threads go around other cards and stay on the board', () => {
  const at = (i: number, j: number) => ({ x: i * CELL_W, y: j * CELL_H });
  const all = [0, 1, 2].flatMap((j) => [0, 1, 2, 3, 4].map((i) => at(i, j)));
  for (const a of all) for (const b of all) if (a !== b) {
    const n = curve(a, b, all).d.match(/-?[\d.]+/g)!.map(Number), y = (t: number) => (1 - t) ** 2 * n[1] + 2 * t * (1 - t) * n[3] + t * t * n[5];
    for (let t = 0; t <= 1; t += 0.05) assert.ok(y(t) > -CARD_H / 2 - 45 && y(t) < 2 * CELL_H + CARD_H / 2 + 45, `${n}`);
  }
});

test('mqtt packets survive being cut anywhere', () => {
  const big = new Uint8Array(70000).map((_, i) => i % 251);
  const all = [encodePublish('a/ö', big, 7, true), encodePublish('b', new Uint8Array(0), 8, false), encodeSubscribe(['x/+'], 9)];
  const joined = new Uint8Array(all.reduce((n, p) => n + p.length, 0));
  let o = 0; for (const p of all) { joined.set(p, o); o += p.length; }
  for (const size of [1, 2, 3, 1000, 65536, joined.length]) {
    const r = new Reader(), got = [];
    for (let i = 0; i < joined.length; i += size) got.push(...r.push(joined.slice(i, i + size)));
    assert.equal(got.length, 3);
    const p = got[0];
    assert.ok(p.type === 'publish' && p.topic === 'a/ö' && p.retain && p.id === 7 && Buffer.from(p.payload).equals(Buffer.from(big)));
  }
});

test('sealed messages open only with the right key and on the right topic', async () => {
  const s = newSecret();
  assert.ok(isSecret(s));
  const a = await openRoom(s), b = await openRoom(s), c = await openRoom(newSecret());
  assert.equal(a.id, b.id); assert.notEqual(a.id, c.id);
  const m = await seal(a.key, 't', utf8('hej'));
  assert.equal(new TextDecoder().decode(await unseal(b.key, 't', m)), 'hej');
  await assert.rejects(unseal(b.key, 'u', m));
  await assert.rejects(unseal(c.key, 't', m));
});

test('pairing hands over the secret to the holder of the key only', async () => {
  const tv = await pairKeys(), other = await pairKeys(), s = newSecret();
  const answer = await sealSecret(s, await publicKey(tv), 'p');
  assert.equal(await unsealSecret(tv, answer, 'p'), s);
  await assert.rejects(unsealSecret(other, answer, 'p'));
  const code = newCode();
  assert.equal(cleanCode(` ${code.slice(0, 2).toLowerCase()}-${code.slice(2)}`), code);
});

test('invite links fit in a small QR code', () => {
  assert.ok(makeQr('https://felixbakar.github.io/crime-board/#join=' + newSecret())!.dim <= 41);
});

test('photos are cut to shape', () => {
  assert.deepEqual(cover(400, 200, 1), { x: 100, y: 0, w: 200, h: 200 });
  assert.deepEqual(cover(200, 400, 1), { x: 0, y: 70, w: 200, h: 200 });
});
