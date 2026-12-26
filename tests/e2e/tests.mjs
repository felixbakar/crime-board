import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const sheet = (p) => p.locator('dialog[open]').last();
const tab = (p, name) => p.locator('nav .tab', { hasText: name }).click();
const btn = (p, name) => p.getByRole('button', { name, exact: true });
const start = async (p, url, { name = 'Felix', title = 'Mordet på herrgården' } = {}) => {
  await p.goto(url);
  await p.getByLabel('Vad heter du?').fill(name);
  await p.getByLabel('Vad heter fallet eller spelet?').fill(title);
  await btn(p, 'Skapa tavlan').click();
  await p.getByText('Tavlan är tom').waitFor();
};
const add = async (p, kind, fields = {}) => {
  await btn(p, 'Lägg till').click();
  await sheet(p).locator('.kind', { hasText: kind }).click();
  for (const [label, v] of Object.entries(fields)) await sheet(p).getByLabel(label).first().fill(v);
  await btn(sheet(p), kind === 'Tidpunkt' ? 'Lägg i tidslinjen' : 'Sätt upp på tavlan').click();
  await p.locator('dialog').waitFor({ state: 'detached' });
};
const pairTv = async (phone, tv, url) => {
  await tv.goto(url + 'tv/');
  await tv.getByText('Redo.').waitFor();
  const code = (await tv.locator('.code').innerText()).trim();
  await tab(phone, 'Tv');
  await phone.getByLabel('Koden som syns på skärmen').fill(code.toLowerCase());
  await btn(phone, 'Anslut').click();
};
const invite = async (phone) => {
  await phone.evaluate(() => { Object.defineProperty(navigator, 'share', { configurable: true, value: async (d) => { window.shared = d.url; } }); });
  await tab(phone, 'Tv');
  await btn(phone, 'Bjud in med länk').click();
  return phone.evaluate(() => window.shared);
};
/** A photo with a red left half and a blue right half. */
const photo = async (p) => ({ name: 'foto.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(await p.evaluate(() => { const c = document.createElement('canvas'); c.width = 2400; c.height = 1200; const g = c.getContext('2d'); g.fillStyle = '#d01010'; g.fillRect(0, 0, 1200, 1200); g.fillStyle = '#1010d0'; g.fillRect(1200, 0, 1200, 1200); return c.toDataURL('image/jpeg', 0.9).split(',')[1]; }), 'base64') });
const card = (p, name) => p.locator('.card', { hasText: name });
/** Colour in the middle of an image, or a part of it, as r, g, b. */
const colour = (img, at) => img.evaluate((i, x) => { const c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight; const g = c.getContext('2d'); g.drawImage(i, 0, 0); return [...g.getImageData(c.width * x, c.height / 2, 1, 1).data].slice(0, 3); }, at);

export const tests = [
  ['what a phone adds shows on the tv and on the other phone, both ways', async ({ device, url }) => {
    const a = await device('phone'), tv = await device('tv'), b = await device('phone');
    await start(a, url);
    await add(a, 'Offer', { Namn: 'Greve Ekskär', 'Dog klockan': '21:40', Dödsorsak: 'förgiftad' });
    await pairTv(a, tv, url);
    await card(tv, 'Greve Ekskär').waitFor();
    await tv.locator('.strip', { hasText: '21:40' }).waitFor();
    assert.match(await card(tv, 'Greve Ekskär').innerText(), /21:40\s*förgiftad/);

    await b.goto(await invite(a));
    assert.ok(!(await b.evaluate(() => location.href)).includes('join'), 'the secret stays in the address');
    await b.getByLabel('Vad heter du?').fill('Anna');
    await btn(b, 'Gå med').click();
    await card(b, 'Greve Ekskär').waitFor();
    await add(b, 'Misstänkt', { Namn: 'Vera', Motiv: 'Arvet' });
    await card(tv, 'Vera').waitFor();
    await a.getByText('Anna la upp Vera').waitFor();
    await tab(a, 'Tavlan');
    await card(a, 'Vera').waitFor();
    await tab(a, 'Tv');
    await a.getByText('Tv:n är ansluten').waitFor();
    await a.locator('.state', { hasText: 'Anna' }).waitFor();
  }],

  ['a photo can be cropped, and the tv gets both the cut-out and the whole picture', async ({ device, url }) => {
    const a = await device('phone'), tv = await device('tv');
    await start(a, url); await pairTv(a, tv, url);
    await btn(a, 'Lägg till').click();
    await sheet(a).locator('.kind', { hasText: 'Ledtråd' }).click();
    await sheet(a).locator('input[type=file]').setInputFiles(await photo(a));
    await sheet(a).locator('.crop img').waitFor();
    await sheet(a).getByLabel('Rubrik').fill('Karta');
    // Drag the photo to the left, so that only its blue half is in the frame.
    const b = await sheet(a).locator('.crop').boundingBox();
    await a.mouse.move(b.x + b.width * 0.9, b.y + 100); await a.mouse.down(); await a.mouse.move(b.x + 5, b.y + 100, { steps: 8 }); await a.mouse.up();
    await btn(sheet(a), 'Sätt upp på tavlan').click();
    await a.locator('dialog').waitFor({ state: 'detached' });
    const img = card(tv, 'Karta').locator('.ph img');
    await img.waitFor();
    const [r, , blue] = await colour(img, 0.3);
    assert.ok(blue > 150 && r < 90, `left part of the cut-out is ${r}, ${blue}`);
    assert.equal(await card(tv, 'Karta').locator('.marker').innerText(), '1');
    await tab(a, 'Kort');
    await a.locator('.cardbtn', { hasText: 'Karta' }).click();
    await btn(sheet(a), 'Visa på tv:n').click();
    const whole = tv.locator('.focus .photo img');
    await whole.waitFor();
    assert.ok((await colour(whole, 0.1))[0] > 150);
    assert.equal(await whole.evaluate((i) => i.naturalWidth), 1600);
  }],

  ['cards move when held, threads join them, and mistakes can be undone', async ({ device, url }) => {
    const p = await device('phone');
    await start(p, url);
    await add(p, 'Misstänkt', { Namn: 'Otto' }); await add(p, 'Misstänkt', { Namn: 'Vera' });
    const centre = async (n) => { const b = await card(p, n).boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
    const from = await centre('Otto');
    await p.mouse.move(from.x, from.y); await p.mouse.down(); await p.waitForTimeout(350); await p.mouse.move(from.x + 30, from.y + 120, { steps: 6 }); await p.mouse.up();
    const to = await centre('Otto');
    assert.ok(Math.abs(to.y - from.y - 120) < 12, `moved ${to.y - from.y}`);
    await btn(p, 'Dra tråd').click();
    await card(p, 'Otto').click(); await card(p, 'Vera').click();
    await sheet(p).getByLabel('Hur hänger de ihop?').fill('Syskon');
    await btn(sheet(p), 'Klar').click();
    await p.locator('.tag', { hasText: 'Syskon' }).waitFor();
    await btn(p, 'Ordna').click();
    await p.waitForTimeout(500);
    await card(p, 'Otto').click();
    await btn(sheet(p), 'Ta bort kortet').click();
    await p.waitForTimeout(100);
    assert.equal(await card(p, 'Otto').count(), 0);
    assert.equal(await p.locator('.tag').count(), 0);
    await btn(p, 'Ångra').click();
    await card(p, 'Otto').waitFor(); await p.locator('.tag', { hasText: 'Syskon' }).waitFor();
  }],

  ['two places at once is pointed out, on the phone and on the tv', async ({ device, url }) => {
    const p = await device('phone'), tv = await device('tv');
    await start(p, url); await pairTv(p, tv, url);
    await tab(p, 'Tavlan');
    await add(p, 'Misstänkt', { Namn: 'Vera' });
    for (const [t, place] of [['21:30', 'Köket'], ['21:30', 'Hallen']]) {
      await btn(p, 'Lägg till').click(); await sheet(p).locator('.kind', { hasText: 'Tidpunkt' }).click();
      await sheet(p).getByLabel('Klockan').fill(t); await sheet(p).getByRole('group', { name: 'Vilka var med?' }).getByRole('button', { name: 'Vera' }).click();
      await sheet(p).getByLabel('Plats').fill(place); await btn(sheet(p), 'Lägg i tidslinjen').click(); await p.locator('dialog').waitFor({ state: 'detached' });
    }
    await tab(p, 'Tider');
    await p.locator('.clash', { hasText: 'Vera kan inte vara på två ställen' }).waitFor();
    await tab(p, 'Tv'); await p.getByRole('radio', { name: 'Tidslinjen' }).click();
    await tv.locator('.lane .ev.bad').nth(1).waitFor();
    await p.getByRole('radio', { name: 'Misstänkta' }).click();
    await tv.getByText('Krockar i tidslinjen').waitFor();
    await tv.keyboard.press('ArrowLeft');
    await tv.locator('.strip').waitFor();
    await p.locator('.segments [aria-checked=true]', { hasText: 'Tavlan' }).waitFor();
  }],

  ['the killer is revealed on the tv, and it can be taken back', async ({ device, url }) => {
    const p = await device('phone'), tv = await device('tv');
    await start(p, url); await add(p, 'Misstänkt', { Namn: 'Betjänten' }); await pairTv(p, tv, url);
    await tab(p, 'Kort'); await p.locator('.cardbtn', { hasText: 'Betjänten' }).click();
    await btn(sheet(p), 'Peka ut som mördaren').click(); await btn(sheet(p), 'Avslöja på tv:n').click();
    await tv.locator('.reveal', { hasText: 'Betjänten' }).waitFor();
    await sheet(p).getByRole('radio', { name: 'Avskriven' }).click();
    await tv.locator('.card .is-cleared .mark').first().waitFor();
  }],

  ['everything survives a reload, also without the relays, and catches up afterwards', async ({ device, net, url }) => {
    const a = await device('phone'), tv = await device('tv');
    await start(a, url); await add(a, 'Vittne', { Namn: 'Ester' }); await pairTv(a, tv, url); await card(tv, 'Ester').waitFor();
    for (const r of Object.values(net)) { r.down = true; r.dropAll(); }
    await a.reload(); await card(a, 'Ester').waitFor();
    await a.getByText('Inte ansluten').waitFor();
    await add(a, 'Plats', { Rubrik: 'Hamnen' });
    await tv.reload(); await card(tv, 'Ester').waitFor();
    await tv.getByText('Inget internet').waitFor();
    for (const r of Object.values(net)) r.down = false;
    await card(tv, 'Hamnen').waitFor({ timeout: 30000 });
  }, { expect: ['WebSocket'] }],

  ['a new case shows everywhere, and the old one can be opened again', async ({ device, url }) => {
    const p = await device('phone'), tv = await device('tv');
    await start(p, url); await add(p, 'Offer', { Namn: 'Greven' }); await pairTv(p, tv, url); await card(tv, 'Greven').waitFor();
    await p.locator('.casename').click(); await sheet(p).getByLabel('Vad heter det?').fill('Mordet på tåget'); await btn(sheet(p), 'Börja ett nytt fall').click();
    await tv.getByRole('heading', { name: 'Mordet på tåget' }).waitFor(); await tv.getByText('Tavlan är tom').waitFor();
    await p.locator('.casename').click(); await sheet(p).locator('.line', { hasText: 'herrgården' }).click();
    await card(tv, 'Greven').waitFor();
  }],

  ['a backup brings everything back on an empty phone', async ({ device, url }) => {
    const a = await device('phone'), b = await device('phone');
    await start(a, url);
    await btn(a, 'Lägg till').click(); await sheet(a).locator('.kind', { hasText: 'Misstänkt' }).click();
    await sheet(a).locator('input[type=file]').setInputFiles(await photo(a)); await sheet(a).locator('.crop img').waitFor();
    await sheet(a).getByLabel('Namn').fill('Vera'); await btn(sheet(a), 'Sätt upp på tavlan').click(); await a.locator('dialog').waitFor({ state: 'detached' });
    await tab(a, 'Tv'); await btn(a, 'Namn, säkerhetskopia och annat').click();
    await a.evaluate(() => { Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => false }); });
    const [file] = await Promise.all([a.waitForEvent('download'), btn(sheet(a), 'Spara en fil').click()]);
    const saved = readFileSync(await file.path());
    await start(b, url, { title: 'Annat' }); await tab(b, 'Tv'); await btn(b, 'Namn, säkerhetskopia och annat').click();
    await sheet(b).locator('input[type=file]').setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: saved });
    await b.getByText('Säkerhetskopian är inläst').waitFor();
    if (await b.getByText('Mordet på herrgården').count() === 0) { await b.locator('.casename').click(); await sheet(b).locator('.line', { hasText: 'herrgården' }).click(); }
    await tab(b, 'Tavlan'); await card(b, 'Vera').locator('.ph img').waitFor();
  }],

  ['works offline once opened, and a new version is offered without losing anything', async ({ device, url, publish, nextVersion }) => {
    const p = await device('phone');
    await start(p, url); await add(p, 'Offer', { Namn: 'Greven' });
    await p.evaluate(() => navigator.serviceWorker.ready); await p.waitForTimeout(500);
    await p.reload(); await card(p, 'Greven').waitFor();
    publish(nextVersion());
    await p.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); await r.update(); });
    await btn(p, 'Uppdatera').click();
    await p.waitForTimeout(1200);
    await card(p, 'Greven').waitFor();
    await tab(p, 'Tv'); await btn(p, 'Namn, säkerhetskopia och annat').click();
    await sheet(p).getByText('Version 99.0.0').waitFor();
  }, { sw: true, expect: ['WebSocket'] }],

  ['every kind of card is visible on the tv, whatever it says', async ({ device, url }) => {
    const p = await device('phone'), tv = await device('tv');
    await p.goto(url); await p.getByText('Prova med ett exempelfall').click(); await pairTv(p, tv, url);
    await tv.locator('.card').nth(11).waitFor(); await tv.waitForTimeout(600);
    const bad = await tv.evaluate(() => [...document.querySelectorAll('.card')].filter((c) => {
      const r = c.getBoundingClientRect(), hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height * 0.86), f = c.firstElementChild.getBoundingClientRect();
      return !hit || !c.contains(hit) || Math.abs(f.width - r.width) > 24 || r.x < 0 || r.right > innerWidth || r.y < 0 || r.bottom > innerHeight;
    }).map((c) => c.innerText));
    assert.deepEqual(bad, []);
  }],

  ['no screen is wider than a small phone', async ({ device, url }) => {
    const p = await device('phone', { viewport: { width: 320, height: 568 } });
    await p.goto(url); await p.getByText('Prova med ett exempelfall').click();
    const fits = async (what) => assert.ok(await p.evaluate(() => [...document.querySelectorAll('.page, .body, .top, nav')].every((e) => e.scrollWidth <= e.clientWidth + 1)), what);
    for (const t of ['Kort', 'Tider', 'Tv']) { await tab(p, t); await fits(t); }
    await btn(p, 'Lägg till').click(); await fits('add');
    await sheet(p).locator('.kind', { hasText: 'Tidpunkt' }).click(); await fits('event'); await btn(sheet(p), 'Stäng').click();
    await tab(p, 'Kort'); await p.locator('.cardbtn', { hasText: 'Vera' }).click(); await fits('card'); await btn(sheet(p), 'Ändra').click(); await fits('form');
  }],
];
