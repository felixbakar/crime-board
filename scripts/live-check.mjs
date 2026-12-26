// Plays a phone and a tv against the published site and the real relays.
// Usage: node scripts/live-check.mjs <url> [chromium|webkit]
import * as pw from 'playwright';
const url = process.argv[2], browser = await pw[process.argv[3] ?? 'chromium'].launch();
const open = async (o) => { const p = await (await browser.newContext({ locale: 'sv-SE', ...o })).newPage(); p.setDefaultTimeout(45000); p.on('pageerror', (e) => console.log('page error', e.message)); p.on('websocket', (w) => { const t = Date.now(); w.on('framereceived', () => { if (!w.told) { w.told = true; console.log('  relay answered', w.url(), Date.now() - t, 'ms'); } }); w.on('socketerror', (e) => console.log('  relay error', w.url(), e)); }); return p; };
const phone = await open({ viewport: { width: 390, height: 844 } }), tv = await open({ viewport: { width: 1920, height: 1080 } });
let t = Date.now();
const lap = (what) => { console.log(`${what}: ${Date.now() - t} ms`); t = Date.now(); };
await tv.goto(url + 'tv/'); await tv.getByText('Redo.').waitFor(); lap('tv ready');
const code = (await tv.locator('.code').innerText()).trim();
await phone.goto(url); await phone.getByText('Prova med ett exempelfall').click();
await phone.locator('nav .tab', { hasText: 'Tv' }).click(); await phone.getByLabel('Koden som syns på skärmen').fill(code); t = Date.now();
await phone.getByRole('button', { name: 'Anslut', exact: true }).click();
await tv.locator('.card').nth(11).waitFor(); lap('paired and the whole board on the tv');
const shot = await phone.evaluate(() => { const c = document.createElement('canvas'); c.width = 2000; c.height = 1500; const g = c.getContext('2d'); for (let i = 0; i < 4000; i++) { g.fillStyle = `hsl(${i % 360} 70% ${30 + (i % 50)}%)`; g.fillRect((i * 97) % 2000, (i * 61) % 1500, 60, 60); } return c.toDataURL('image/jpeg', 0.9).split(',')[1]; });
await phone.getByRole('button', { name: 'Lägg till', exact: true }).click();
await phone.locator('.kind', { hasText: 'Misstänkt' }).click();
await phone.locator('dialog input[type=file]').setInputFiles({ name: 'a.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(shot, 'base64') });
await phone.locator('.crop img').waitFor(); await phone.getByLabel('Namn').fill('Provperson'); t = Date.now();
await phone.getByRole('button', { name: 'Sätt upp på tavlan' }).click();
await tv.locator('.card', { hasText: 'Provperson' }).waitFor(); lap('new card on the tv');
await tv.locator('.card', { hasText: 'Provperson' }).locator('.ph img').waitFor(); lap('its photo on the tv');
// A second phone that joins when nobody else is online gets everything from the relays.
const link = await phone.evaluate(() => new Promise((ok) => { Object.defineProperty(navigator, 'share', { configurable: true, value: async (d) => ok(d.url) }); [...document.querySelectorAll('button')].find((b) => b.textContent.includes('Bjud in')).click(); }));
await phone.waitForTimeout(8000); await phone.context().close(); await tv.context().close();
const late = await open({ viewport: { width: 390, height: 844 } }); t = Date.now();
await late.goto(link); await late.getByRole('button', { name: 'Gå med' }).click();
await late.locator('.card', { hasText: 'Provperson' }).locator('.ph img').waitFor(); lap('a late phone has the board and the photo');
// Leave nothing behind on the relays.
await late.locator('.casename').click(); await late.getByText('Ta bort det här fallet').click(); await late.getByText('Tryck igen').click(); await late.waitForTimeout(4000);
await browser.close(); console.log('live check passed');
