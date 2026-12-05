const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export const go = (request, to) => Response.redirect(new URL(to, request.url), 303);
export const text = (form, key, max) => String(form.get(key) || '').replace(/\r\n/g, '\n').trim().slice(0, max);
export const email = v => {
  const e = String(v || '').trim().toLowerCase();
  return e.length <= 254 && EMAIL.test(e) ? e : null;
};
export const compact = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== '' && v != null));
export const teable = (env, path, init = {}) => fetch(`${(env.TEABLE_BASE || 'https://app.teable.ai').replace(/\/+$/, '')}${path}`, {
  ...init,
  headers: { Authorization: `Bearer ${env.TEABLE_TOKEN}`, 'Content-Type': 'application/json' },
  signal: AbortSignal.timeout(5000),
});

export async function list({ request, env, waitUntil }, name, tableId, map) {
  const key = new Request(new URL(`/api/${name}`, request.url)), backup = new Request(new URL(`/api/${name}-backup`, request.url));
  const hit = await caches.default.match(key);
  if (hit) return hit;
  const keep = (to, data, age) => {
    const out = Response.json(data, { headers: { 'Cache-Control': `public, max-age=${age}` } });
    waitUntil(caches.default.put(to, out.clone()));
    return out;
  };
  try {
    if (!env.TEABLE_TOKEN || !tableId) throw new Error('TEABLE_TOKEN or table ID missing');
    // ponytail: one page of 100 (Teable's cap for new personal tokens), filtered here; page with skip once the table outgrows it
    const res = await teable(env, `/api/table/${encodeURIComponent(tableId)}/record?fieldKeyType=name&take=100`);
    if (!res.ok) throw new Error(`Teable ${res.status}`);
    const data = map((await res.json()).records);
    keep(backup, data, 86400);
    return keep(key, data, 600);
  } catch (e) {
    console.error(`${name}:`, e.message);
    const old = await caches.default.match(backup);
    return old ? keep(key, await old.json(), 600) : keep(key, [], 60);
  }
}

const create = async (env, tableId, fields) => {
  const res = await teable(env, `/api/table/${tableId}/record`, { method: 'POST', body: JSON.stringify({ fieldKeyType: 'id', records: [{ fields }] }) });
  if (!res.ok && (await res.json().catch(() => ({}))).data?.domainCode !== 'validation.field.unique') throw new Error(`Teable ${res.status}`);
};

export const handler = (tableId, done, parse, allow, write = create) => async ({ request, env }) => {
  if (+request.headers.get('content-length') > 16384) return go(request, '/fejl');
  let form;
  try { form = await request.formData(); } catch { return go(request, '/fejl'); }
  const fields = parse(form);
  if (!fields) return go(request, '/fejl');
  if (!env.TEABLE_TOKEN) {
    console.error('form: TEABLE_TOKEN missing');
    return go(request, '/fejl');
  }
  try {
    if (allow && !(await allow(fields, env))) return go(request, '/fejl');
    await write(env, tableId, fields);
    return go(request, done);
  } catch (e) {
    console.error('form:', e.message);
    return go(request, '/fejl');
  }
};
