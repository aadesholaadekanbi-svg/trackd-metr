// trackd.metr: your own small web address. It holds nothing: no Stacked key, no fans, no messages. It only passes on what a
// browser asks to the PC where trackd.metr runs, and the answer back. The PC decides who gets in.
// The first PC that calls in owns this address. Another PC can't take it over.
const pack = (h, b) => { const j = new TextEncoder().encode(JSON.stringify(h)), o = new Uint8Array(4 + j.length + (b ? b.byteLength : 0)); new DataView(o.buffer).setUint32(0, j.length); o.set(j, 4); if (b) o.set(new Uint8Array(b), 4 + j.length); return o; };
const unpack = (a) => { const n = new DataView(a).getUint32(0); return [JSON.parse(new TextDecoder().decode(new Uint8Array(a, 4, n))), new Uint8Array(a, 4 + n)]; };
const hash = async (s) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map((x) => x.toString(16).padStart(2, '0')).join('');
const SAFE = { 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex, nofollow', 'Strict-Transport-Security': 'max-age=31536000' };
const OFF = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Not open right now</title><style>body{margin:0;height:100vh;display:grid;place-items:center;font:16px/1.55 system-ui,sans-serif;background:#EEF0F4;color:#111318}div{background:#fff;border-radius:20px;padding:34px 38px;max-width:380px;box-shadow:0 10px 40px rgba(16,18,24,.08)}b{font-size:22px;display:block;margin-bottom:6px}p{margin:0;color:#6B7280}</style><div><b>Not open right now</b><p>The computer this runs on is off or offline. This page tries again by itself.</p></div><script>setTimeout(()=>location.reload(),15000)</script>`;
const json = (o, s) => new Response(JSON.stringify(o), { status: s, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...SAFE } });

export default { fetch(req, env) { return env.HUB.get(env.HUB.idFromName('hub')).fetch(req); } };

export class Hub {
  constructor(state) { this.state = state; this.wait = new Map(); this.n = 0; this.id = crypto.randomUUID().slice(0, 8); state.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong')); }
  async fetch(req) {
    const url = new URL(req.url); if (url.pathname === '/_host') return this.host(req);
    if (!['GET', 'HEAD', 'POST', 'PUT'].includes(req.method)) return json({ error: 'No.' }, 405);
    const from = req.headers.get('Origin'); if ((from && from !== url.origin) || (req.headers.get('Sec-Fetch-Site') === 'cross-site' && url.pathname.startsWith('/api/'))) return json({ error: 'Forbidden' }, 403);
    const pc = this.state.getWebSockets('pc')[0], api = /^\/(api|door)\//.test(url.pathname); if (!pc) return api ? json({ error: 'The computer this runs on is off or offline.', off: 1 }, 503) : new Response(OFF, { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', ...SAFE } });
    let body = null; if (req.method === 'POST' || req.method === 'PUT') { if (Number(req.headers.get('Content-Length') || 0) > 900e3) return json({ error: 'Too large' }, 413); body = await req.arrayBuffer(); if (body.byteLength > 900e3) return json({ error: 'Too large' }, 413); }
    const i = this.id + (++this.n), tm = /(?:^|;\s*)(tm=[A-Za-z0-9_-]{20,100})/.exec(req.headers.get('Cookie') || ''), h = { i, m: req.method === 'HEAD' ? 'GET' : req.method, u: url.pathname + url.search, host: url.host, ip: req.headers.get('CF-Connecting-IP') || '', ua: req.headers.get('User-Agent') || '', x: req.headers.get('X-App') === '1' ? 1 : 0, ct: req.headers.get('Content-Type') || '', ck: tm ? tm[1] : '' };
    return new Promise((ok) => { const t = setTimeout(() => { this.wait.delete(i); ok(json({ error: 'That took too long. Try again.' }, 504)); }, 36e3); this.wait.set(i, { ok, t, parts: [], s: 0, h: {}, head: req.method === 'HEAD' }); try { pc.send(pack(h, body)); } catch { clearTimeout(t); this.wait.delete(i); ok(json({ error: 'The computer this runs on is off or offline.', off: 1 }, 503)); } });
  }
  async host(req) {
    const key = (req.headers.get('Authorization') || '').replace(/^Bearer /, ''); if (!/^[A-Za-z0-9_-]{40,100}$/.test(key)) return json({ error: 'trackd.metr' }, 401); const mine = await this.state.storage.get('pc'), h = await hash(key);
    if (mine && mine !== h) return json({ error: 'taken' }, 403); if (req.method === 'DELETE') { for (const w of this.state.getWebSockets('pc')) w.close(1000, 'bye'); await this.state.storage.deleteAll(); return json({ ok: true }, 200); }
    if (req.headers.get('Upgrade') !== 'websocket') return json({ error: 'trackd.metr' }, 426); if (!mine) await this.state.storage.put('pc', h); for (const w of this.state.getWebSockets('pc')) w.close(1000, 'newer'); const [a, b] = Object.values(new WebSocketPair()); this.state.acceptWebSocket(b, ['pc']); return new Response(null, { status: 101, webSocket: a });
  }
  webSocketMessage(ws, m) {
    if (typeof m === 'string') return; const [h, b] = unpack(m), w = this.wait.get(h.i); if (!w) return; if (h.s) { w.s = h.s; w.h = h.h || {}; } w.parts.push(b.slice()); if (h.more) return; clearTimeout(w.t); this.wait.delete(h.i); let n = 0; for (const p of w.parts) n += p.length; const o = new Uint8Array(n); n = 0; for (const p of w.parts) { o.set(p, n); n += p.length; }
    const hd = new Headers({ 'Content-Type': w.h.ct || 'application/octet-stream', 'Cache-Control': w.h.cc || 'no-store', ...SAFE }); if (w.h.gz) hd.set('Content-Encoding', 'gzip'); if (w.h.ck) hd.append('Set-Cookie', w.h.ck); if (w.h.lo) hd.set('Location', w.h.lo); w.ok(new Response(w.head || w.s === 204 ? null : o, { status: w.s || 502, headers: hd, encodeBody: w.h.gz ? 'manual' : 'automatic' }));
  }
  webSocketClose(ws, code) { try { ws.close(code === 1005 || code === 1006 ? 1000 : code); } catch { /* gone */ } this.drop(); }
  webSocketError() { this.drop(); }
  drop() { if (this.state.getWebSockets('pc').some((w) => w.readyState === 1)) return; for (const [i, w] of this.wait) { clearTimeout(w.t); w.ok(json({ error: 'The computer this runs on went offline.', off: 1 }, 503)); this.wait.delete(i); } }
}
