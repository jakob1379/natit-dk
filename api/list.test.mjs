import test from 'node:test';
import assert from 'node:assert/strict';
import { onRequestGet as quotes } from './quotes.js';
import { onRequestGet as events } from './events.js';

const MIN = 60_000;
const quote = { id: 'rec1', fields: { Citat: 'Hej', Navn: 'A', Godkendt: true, Samtykke: true } };
const event = { id: 'recA', fields: { Navn: 'Julefrokost', Dato: '2026-12-05T12:00:00.000Z', 'Tilmelding åben': true } };

const setup = (t, records) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-05T08:00:00Z') });
  const store = new Map(), state = { up: true, asked: 0 };
  globalThis.caches = { default: {
    match: async key => { const hit = store.get(key.url); return hit && Date.now() < hit.until ? hit.res.clone() : undefined; },
    put: async (key, res) => { store.set(key.url, { res, until: Date.now() + 1000 * /max-age=(\d+)/.exec(res.headers.get('Cache-Control'))[1] }); },
  } };
  globalThis.fetch = async () => {
    state.asked++;
    if (!state.up) throw new Error('timeout');
    return Response.json({ records });
  };
  return state;
};
const visit = async handler => {
  const waits = [];
  const res = await handler({ request: new Request('https://natit.dk/'), env: { TEABLE_TOKEN: 't', TEABLE_TABLE_ID: 'tblQ' }, waitUntil: p => waits.push(p) });
  await Promise.all(waits);
  return res.json();
};

test('when Teable fails, visitors get the last good answer for a day and only the first one waits for Teable', async t => {
  const teable = setup(t, [quote]);
  const good = await visit(quotes);
  assert.equal(good[0].quote, 'Hej');
  t.mock.timers.tick(11 * MIN);
  teable.up = false;
  assert.deepEqual(await visit(quotes), good);
  assert.deepEqual(await visit(quotes), good);
  assert.equal(teable.asked, 2);
  t.mock.timers.tick(25 * 60 * MIN);
  assert.deepEqual(await visit(quotes), []);
});

test('when Teable fails and nothing is saved, the list is empty and Teable is left alone for a minute', async t => {
  const teable = setup(t, [quote]);
  teable.up = false;
  assert.deepEqual(await visit(quotes), []);
  assert.deepEqual(await visit(quotes), []);
  assert.equal(teable.asked, 1);
  t.mock.timers.tick(MIN + 1000);
  teable.up = true;
  assert.equal((await visit(quotes))[0].quote, 'Hej');
});

test('a saved event is not shown once its date has passed', async t => {
  const teable = setup(t, [event]);
  assert.equal((await visit(events))[0].name, 'Julefrokost');
  teable.up = false;
  t.mock.timers.tick(3 * 60 * MIN);
  assert.equal((await visit(events))[0].name, 'Julefrokost');
  t.mock.timers.tick(2 * 60 * MIN);
  assert.deepEqual(await visit(events), []);
});
