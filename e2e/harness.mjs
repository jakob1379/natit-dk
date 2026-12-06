import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const cleanup = [];
export const stop = () => cleanup.splice(0).forEach(f => f());
process.on('exit', stop);
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => process.exit(1));

const tmp = () => {
  const dir = mkdtempSync(join(tmpdir(), 'natit-e2e-'));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true, maxRetries: 3 }));
  return dir;
};
const run = (cmd, args, opts) => {
  const child = spawn(cmd, args, { detached: true, ...opts });
  cleanup.unshift(() => { try { process.kill(-child.pid, 'SIGKILL'); } catch {} });
  return child;
};
const listen = async server => {
  await once(server.listen(0, '127.0.0.1'), 'listening');
  return server.address().port;
};
const poll = async (what, fn, ms = 15000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise(r => setTimeout(r, 25))) {
    const v = await fn();
    if (v) return v;
  }
  throw new Error(`timed out waiting for ${what}`);
};

export const openEvent = (id, Navn) => ({ id, fields: { Navn, Dato: '2099-12-12T17:00:00.000Z', Tilmeldingsfrist: '2099-12-04T22:59:00.000Z', Sted: 'Lokalet på HCØ', 'Tilmelding åben': true } });

export async function teable(tables = {}) {
  const writes = [];
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://teable');
    const [, table, id] = url.pathname.match(/^\/api\/table\/(\w+)\/record(?:\/(\w+))?$/) || [];
    const body = Buffer.concat(await Array.fromAsync(req)).toString();
    const filter = JSON.parse(url.searchParams.get('filter') || 'null')?.filterSet[0];
    const rows = tables[table] || [], row = rows.find(r => r.id === id);
    const json = (status, data) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(data));
    if (req.method === 'POST') return writes.push(['POST', table, JSON.parse(body).records[0].fields]), json(201, { records: [{ id: 'recNew' }] });
    if (req.method === 'DELETE') return writes.push(['DELETE', table, id]), json(200, {});
    if (!id) return json(200, { records: rows.filter(r => !filter || r.fields[filter.fieldId] === filter.value) });
    return row ? json(200, row) : json(404, {});
  });
  const url = `http://127.0.0.1:${await listen(server)}`;
  cleanup.push(() => { server.close(); server.closeAllConnections(); });
  return { url, writes };
}

export async function worker(teableUrl) {
  const dir = tmp(), probe = createServer(), port = await listen(probe);
  await new Promise(r => probe.close(r));
  run('wrangler', ['dev', '--port', port, '--ip', '127.0.0.1', '--var', `TEABLE_BASE:${teableUrl}`, '--var', 'TEABLE_TOKEN:t', '--persist-to', dir], {
    cwd: new URL('..', import.meta.url), stdio: 'ignore', env: { ...process.env, HOME: dir, XDG_CONFIG_HOME: dir, WRANGLER_SEND_METRICS: 'false' },
  });
  const url = `http://127.0.0.1:${port}`;
  await poll('wrangler dev', () => fetch(`${url}/favicon.svg`).then(r => r.ok, () => false), 60000);
  return url;
}

const KEYS = { Tab: 9, Enter: 13 };

// --password-store=basic: otherwise Chromium asks the desktop keyring for its cookie key, and every request waits on a locked one
export async function browser() {
  const flags = (process.env.CHROMIUM_FLAGS || '').split(/\s+/).filter(Boolean);
  const child = run(process.env.CHROMIUM || 'chromium', ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${tmp()}`, '--no-first-run', '--password-store=basic', ...flags, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  const ws = new WebSocket(await new Promise((ok, no) => {
    let err = '';
    child.stderr.on('data', d => { err += d; const m = err.match(/ws:\/\/\S+/); if (m) ok(m[0]); });
    child.on('exit', () => no(new Error(`chromium did not start: ${err}`)));
  }));
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  cleanup.unshift(() => ws.close());
  let n = 0, visitors = 0;
  const pending = new Map(), listeners = new Set();
  ws.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (!m.id) return listeners.forEach(l => l(m));
    const { ok, no } = pending.get(m.id);
    pending.delete(m.id);
    m.error ? no(new Error(m.error.message)) : ok(m.result);
  };
  const send = (method, params, sessionId) => new Promise((ok, no) => {
    pending.set(++n, { ok, no });
    ws.send(JSON.stringify({ id: n, method, params, sessionId }));
  });

  return async function page(width = 1280, height = 800) {
    const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    const cdp = (method, params) => send(method, params, sessionId);
    await cdp('Page.enable');
    await cdp('Network.enable');
    // the site under test is plain http on localhost; this keeps the web fonts and everything else off the network
    await cdp('Network.setBlockedURLs', { urls: ['https://*'] });
    // the rate limit keys on this header (Cloudflare sets it in production), so every page is its own visitor
    await cdp('Network.setExtraHTTPHeaders', { headers: { 'CF-Connecting-IP': `192.0.2.${++visitors}` } });
    await cdp('Emulation.setFocusEmulationEnabled', { enabled: true });
    await cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 600 });

    const evaluate = async (fn, ...args) => {
      const { result, exceptionDetails } = await cdp('Runtime.evaluate', { expression: `(${fn})(...${JSON.stringify(args)})`, returnByValue: true, awaitPromise: true });
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description || exceptionDetails.text);
      return result.value;
    };
    const nav = async act => {
      let hear;
      const load = new Promise(ok => listeners.add(hear = m => m.sessionId === sessionId && m.method === 'Page.loadEventFired' && ok()));
      try {
        await act();
        await Promise.race([load, new Promise((_, no) => setTimeout(no, 15000, new Error('no page load followed')).unref())]);
      } finally { listeners.delete(hear); }
    };
    const press = async key => {
      for (const type of ['keyDown', 'keyUp']) await cdp('Input.dispatchKeyEvent', { type, key, code: key, windowsVirtualKeyCode: KEYS[key], ...(key === 'Enter' && type === 'keyDown' && { text: '\r' }) });
    };
    const click = async selector => {
      const at = await evaluate(s => {
        const e = document.querySelector(s);
        if (!e) return `${s} is not in the page`;
        e.scrollIntoView({ block: 'center', behavior: 'instant' });
        const r = e.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2, top = document.elementFromPoint(x, y);
        return e.contains(top) ? [x, y] : `${s} cannot be clicked: ${top ? `<${top.localName} class="${top.className}"> is in the way` : 'it is outside the viewport'}`;
      }, selector);
      if (typeof at === 'string') throw new Error(at);
      for (const type of ['mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type, x: at[0], y: at[1], button: 'left', clickCount: 1 });
    };
    const type = async (selector, text) => {
      await click(selector);
      for (const [i, line] of text.split('\n').entries()) {
        if (i) await press('Enter');
        if (line) await cdp('Input.insertText', { text: line });
      }
    };

    return {
      evaluate, nav, press, click, type,
      until: (fn, ...args) => poll(`${fn}`, () => evaluate(fn, ...args).catch(() => false)),
      goto: url => nav(() => cdp('Page.navigate', { url })),
      close: () => send('Target.closeTarget', { targetId }),
    };
  };
}
