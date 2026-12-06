import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { teable, worker, browser, openEvent, stop } from './harness.mjs';

const EVENTS = 'tbldAIQvH0lucSpwhjo', QUOTES = 'tblFW1AiHL2M6sQvuZd', LIST = 'tblc0NbT3ShlCxvUuPN', SIGNUPS = 'tblDziiPvSXuOwfHtmM';
const EMAIL = 'fldTPvuAu5W4G7IYK3F';

const site = async tables => {
  const fake = await teable(tables);
  return { ...fake, url: await worker(fake.url) };
};
const open = await site({
  [EVENTS]: [openEvent('recJul', 'Julefrokost')],
  [QUOTES]: [
    { id: 'recQ1', fields: { Citat: 'Jeg bruger stadig lineær algebra', Navn: 'Grace Hopper', Spor: 'Matematik', Årgang: 2011, Nu: 'aktuar', Godkendt: true, Samtykke: true } },
    { id: 'recQ2', fields: { Citat: 'Ikke godkendt endnu', Navn: 'Skjult', Samtykke: true } },
  ],
  [LIST]: [{ id: 'recA1', fields: { [EMAIL]: 'ada@example.dk' } }, { id: 'recG', fields: { [EMAIL]: 'grace@example.dk' } }, { id: 'recA2', fields: { [EMAIL]: 'ada@example.dk' } }],
});
const closed = await site({ [EVENTS]: [{ id: 'recLukket', fields: { Navn: 'Lukket fest', 'Tilmelding åben': false } }, { ...openEvent('recSent', 'Sommerfest'), fields: { ...openEvent('recSent', 'Sommerfest').fields, Tilmeldingsfrist: '2020-01-01T12:00:00.000Z' } }] });
const page = await browser();
after(stop);

const visit = async (t, url, ...size) => {
  const p = await page(...size);
  t.after(p.close);
  await p.goto(url);
  return p;
};
const phone = [375, 667];
const seen = (p, selector) => p.evaluate(s => document.querySelector(s)?.innerText ?? null, selector);
const confirmation = async p => {
  await p.until(() => { const r = document.querySelector('.ok:target')?.getBoundingClientRect(); return !r || (r.height && r.top >= 0 && r.bottom <= innerHeight); });
  return p.evaluate(() => [location.pathname + location.hash, document.querySelector('.ok:target')?.innerText, document.querySelectorAll(':popover-open').length]);
};
const lines = (length, width, char = 'x') => Array.from({ length }, (_, i) => (i + 1) % width ? char : '\n').join('').slice(0, -1) + '!';
const quote = async (p, fields) => {
  await p.click('.strip li.open button');
  for (const [id, text] of Object.entries({ citat: 'Vi kan begge dele', navn: 'Ada', ...fields })) await p.type(`#c-${id}`, text);
  await p.click('#citat [name=samtykke]');
};
const send = p => p.nav(() => p.click(':popover-open button[type=submit]'));

test('the front page shows approved quotes from Teable and the open event with its signup dialog', async t => {
  const p = await visit(t, open.url);
  const strip = await seen(p, '.strip-list');
  assert.match(strip, /”Jeg bruger stadig lineær algebra”\s+Grace Hopper, Matematik 2011, aktuar/);
  assert.doesNotMatch(strip, /Ikke godkendt endnu/);
  assert.match(await seen(p, '#arrangementer'), /Julefrokost\s+Lørdag 12\. december kl\. 18\.00\. Lokalet på HCØ\. Tilmelding senest fredag 4\. december kl\. 23\.59\.\s+Tilmeld dig/);
  await p.click('#arrangementer button');
  assert.match(await seen(p, '#arrangement:popover-open'), /^×\s+Julefrokost\s+Lørdag 12\. december kl\. 18\.00\. Lokalet på HCØ\. Tilmelding senest fredag 4\. december kl\. 23\.59\./);
  assert.equal(await p.evaluate(() => document.querySelector('#arrangement [name=event]').value), 'recJul');
});

test('an event past its signup deadline stays on the page, but without a signup button or dialog', async t => {
  const p = await visit(t, closed.url);
  assert.match(await seen(p, '#arrangementer'), /Sommerfest\s+Lørdag 12\. december kl\. 18\.00\.[^\n]*\s+Tilmeldingen er lukket\./);
  assert.doesNotMatch(await seen(p, '#arrangementer'), /Lukket fest|Tilmeld dig/);
  assert.equal(await seen(p, '#arrangement'), null);
});

test('/julefrokost opens the signup dialog with keyboard focus inside it (JGA-445)', async t => {
  const p = await visit(t, `${open.url}/julefrokost`);
  await p.until(() => document.querySelector('#arrangement:popover-open'));
  await p.press('Tab');
  assert.equal(await p.evaluate(() => document.activeElement.closest('[popover]')?.id ?? `outside, on <${document.activeElement.localName}>`), 'arrangement');
});

test('Enter in the mailing-list form subscribes', async t => {
  const p = await visit(t, open.url);
  await p.type('#email', 'Ada@Example.dk');
  await p.type('#name', ' Ada Lovelace');
  await p.nav(() => p.press('Enter'));
  assert.deepEqual(await confirmation(p), ['/#tilmeldt', 'Tak. Du er på listen.', 0]);
  assert.deepEqual(open.writes.at(-1), ['POST', LIST, { [EMAIL]: 'ada@example.dk', fldP8QgK7Fe5Uqz1iZO: 'Ada Lovelace' }]);
});

test('"Afmeld" deletes every row with that email and nobody else', async t => {
  const p = await visit(t, open.url, ...phone), before = open.writes.length;
  await p.type('#email', 'ada@example.dk');
  await p.nav(() => p.click('.afmeld'));
  assert.deepEqual(await confirmation(p), ['/#afmeldt', 'Du er afmeldt, og din e-mail er slettet.', 0]);
  assert.deepEqual(open.writes.slice(before), [['DELETE', LIST, 'recA1'], ['DELETE', LIST, 'recA2']]);
});

test('a quote that fills all 280 characters, line breaks included, is stored whole with every field (JGA-443)', async t => {
  const p = await visit(t, open.url, ...phone), citat = lines(280, 40);
  await quote(p, { citat, nu: 'data scientist hos Ørsted', navn: 'Ada Lovelace', aar: '2012', link: 'https://example.dk/projekt', email: 'Ada@Example.dk' });
  await p.evaluate(() => { const s = document.querySelector('#c-spor'); s.value = 'Økologi og natur'; s.dispatchEvent(new Event('change', { bubbles: true })); });
  await send(p);
  assert.deepEqual(await confirmation(p), ['/#tak-citat', 'Tak! Vi læser dit svar og sætter det på siden, når vi har godkendt det.', 0]);
  assert.deepEqual(open.writes.at(-1), ['POST', QUOTES, {
    fldJdyojNUZW0pn2dN9: citat, fldTcoMSOISzLx12oZI: 'Ada Lovelace', fldOpq13iGpBKTdsFm8: 'Økologi og natur', fld2Wcj1cAVuaoLwOWd: 2012,
    fldpFeW5YS7qvvJdcfS: 'data scientist hos Ørsted', fldPZvcMdBv5g2ogi2A: 'https://example.dk/projekt', fld3ZIm6tSBYzbJeeVk: 'ada@example.dk', fldIOLbj9TOEVM2Qd5w: true,
  }]);
});

test('a signup whose remark fills all 1000 characters with line breaks and three-byte characters is stored whole with every field (JGA-443)', async t => {
  const p = await visit(t, open.url, ...phone), remark = lines(1000, 50, '€');
  await p.click('#arrangementer button');
  await p.type('#j-navn', 'Ada Lovelace');
  await p.click('[name=kommer][value=Måske]');
  await p.type('#j-email', 'Ada@Example.dk');
  await p.click('[name=kost][value=Vegetar]');
  await p.click('[name=kost][value="Intet svinekød"]');
  await p.type('#j-bem', remark);
  await send(p);
  assert.deepEqual(await confirmation(p), ['/#tak-tilmelding', 'Tak! Du er tilmeldt. Vi skriver, når planen er klar.', 0]);
  assert.deepEqual(open.writes.at(-1), ['POST', SIGNUPS, {
    fldbQRz7MyIYFrvjAOa: 'Ada Lovelace', fldZBYy9loY1AKCMFp8: { id: 'recJul' }, fldPl4G6NSeaLAwYIwn: 'Måske',
    fldOSOs92nios4yjoyp: 'ada@example.dk', fldZi27oUycy6ltbo3o: ['Vegetar', 'Intet svinekød'], fldqY45gb1NJAkJCXZG: remark,
  }]);
});

test('a link with a space in it and a year typed as 2e3 are stored, since the browser lets both through', async t => {
  const p = await visit(t, open.url);
  await quote(p, { link: 'https://example.dk/min side', aar: '2e3' });
  await send(p);
  assert.equal((await confirmation(p))[0], '/#tak-citat');
  assert.deepEqual(open.writes.at(-1)[2], { fldJdyojNUZW0pn2dN9: 'Vi kan begge dele', fldTcoMSOISzLx12oZI: 'Ada', fld2Wcj1cAVuaoLwOWd: 2000, fldPZvcMdBv5g2ogi2A: 'https://example.dk/min side', fldIOLbj9TOEVM2Qd5w: true });
});

test('required fields holding only spaces are caught in the browser, not on the error page', async t => {
  const p = await visit(t, open.url);
  await quote(p, { citat: ' \n ', navn: '   ' });
  await p.click('#citat button[type=submit]');
  assert.deepEqual(await p.evaluate(() => ['#c-citat', '#c-navn'].map(s => document.querySelector(s).validity.valueMissing)), [true, true]);
  await p.type('#c-citat', 'Vi kan begge dele');
  await p.type('#c-navn', 'Ada ');
  await send(p);
  assert.equal((await confirmation(p))[0], '/#tak-citat');
  assert.deepEqual(open.writes.at(-1)[2], { fldJdyojNUZW0pn2dN9: 'Vi kan begge dele', fldTcoMSOISzLx12oZI: 'Ada', fldIOLbj9TOEVM2Qd5w: true });
});

test('the mailing-list email field stops at the 254 characters the server accepts', async t => {
  const p = await visit(t, open.url);
  await p.type('#email', `${'a'.repeat(300)}@example.dk`);
  assert.equal(await p.evaluate(() => document.querySelector('#email').value.length), 254);
});

test('the sixth submission from one visitor within a minute lands on the error page', async t => {
  const p = await visit(t, closed.url), left = 60_000 - Date.now() % 60_000;
  // the limiter counts per clock minute, so six submissions must not straddle one
  if (left < 5000) await new Promise(r => setTimeout(r, left));
  for (let i = 1; i <= 6; i++) {
    await p.type('#email', `nr${i}@example.dk`);
    await p.nav(() => p.click('#tilmeld button[type=submit]'));
    assert.equal(await p.evaluate(() => location.pathname + location.hash), i < 6 ? '/#tilmeldt' : '/fejl', `submission ${i}`);
  }
  assert.equal(await seen(p, 'h1'), 'Det gik ikke');
  assert.deepEqual(closed.writes.map(w => w[2][EMAIL]), [1, 2, 3, 4, 5].map(i => `nr${i}@example.dk`));
});
