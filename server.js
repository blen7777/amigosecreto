/* Servidor sin dependencias: Node 18+. Estado en vivo por SSE, acciones por POST. */
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto');
const { Room } = require('./public/engine.js');

const PORT = process.env.PORT || 3000;
const DATA = process.env.DATA_FILE || path.join(__dirname, 'data', 'salas.json');
const KEEP_DAYS = 90, EMPTY_DAYS = 3, MAX_ROOMS = 2000;
const MAX_CREATE = 10, MAX_BAD_PINS = 30; // por dirección IP: salas por hora y PIN equivocados cada 10 minutos
const rooms = new Map(); // pin -> { room, clients:Set<{res, token, pid}> }

const lan = () => {
  const all = Object.values(os.networkInterfaces()).flat().filter(i => i.family === 'IPv4' && !i.internal).map(i => i.address);
  return all.find(a => a.startsWith('192.168.')) || all.find(a => a.startsWith('10.')) || all[0];
};
const publicUrl = () => (process.env.PUBLIC_URL || '').replace(/\/+$/, '') || (lan() ? `http://${lan()}:${PORT}` : `http://localhost:${PORT}`);

/* ---------- salas ---------- */
function add(pin, make) {
  const entry = { clients: new Set() };
  entry.room = make({
    rand: n => crypto.randomInt(n),
    id: () => crypto.randomBytes(16).toString('hex'),
    changed: () => { if (rooms.get(pin) === entry) { push(entry); save(); } },
    react: r => { for (const c of entry.clients) if (c.token === entry.room.d.hostToken) c.res.write(`event: react\ndata: ${JSON.stringify(r)}\n\n`); },
  });
  rooms.set(pin, entry);
  return entry;
}
function push(entry) {
  for (const c of [...entry.clients]) {
    const v = entry.room.view(c.token);
    if (v) c.res.write(`data: ${JSON.stringify(v)}\n\n`);
    else { c.res.write('event: gone\ndata: {}\n\n'); entry.clients.delete(c); c.res.end(); }
  }
}
function drop(pin) {
  const e = rooms.get(pin);
  rooms.delete(pin);
  clearTimeout(e.room.timer);
  for (const c of e.clients) c.res.end('event: gone\ndata: {}\n\n');
}
let saving;
function save(now) {
  clearTimeout(saving);
  const write = () => {
    fs.mkdirSync(path.dirname(DATA), { recursive: true });
    fs.writeFileSync(DATA + '.tmp', JSON.stringify([...rooms.values()].map(e => e.room.d)), { mode: 0o600 });
    fs.renameSync(DATA + '.tmp', DATA);
  };
  if (now) write(); else saving = setTimeout(() => { try { write(); } catch (e) { console.error('No se pudo guardar:', e.message); } }, 400);
}
if (fs.existsSync(DATA))
  for (const d of JSON.parse(fs.readFileSync(DATA, 'utf8')))
    if (Date.now() - d.createdAt < KEEP_DAYS * 864e5) add(d.pin, h => new Room(d, h));

/* ---------- limpieza y límites ---------- */
const hits = new Map(); // clave -> { n, until }
function hit(key, ms) {
  let h = hits.get(key);
  if (!h || h.until < Date.now()) hits.set(key, h = { n: 0, until: Date.now() + ms });
  return h;
}
// Detrás de un proxy todas las conexiones llegan con la IP del proxy; la real viene en una cabecera.
// TRUST_PROXY=1 usa la última IP de X-Forwarded-For; también acepta el nombre de otra cabecera, como x-real-ip.
const IP_HEADER = process.env.TRUST_PROXY === '1' ? 'x-forwarded-for' : (process.env.TRUST_PROXY || '').toLowerCase();
const ipOf = req => (IP_HEADER && String(req.headers[IP_HEADER] || '').split(',').pop().trim()) || req.socket.remoteAddress;
function sweep() {
  const now = Date.now();
  for (const [k, h] of hits) if (h.until < now) hits.delete(k);
  let removed = false;
  for (const [pin, e] of rooms) {
    const days = (now - e.room.d.createdAt) / 864e5;
    if (days < KEEP_DAYS && (days < EMPTY_DAYS || e.room.d.players.length || e.clients.size)) continue;
    drop(pin); removed = true;
  }
  if (removed) save();
}
sweep();
setInterval(sweep, 600000).unref();

/* ---------- http ---------- */
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2' };
const FILES = new Set(fs.readdirSync(path.join(__dirname, 'public')));
const json = (res, code, body) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
const readBody = req => new Promise((ok, no) => {
  let s = '';
  req.on('data', c => { s += c; if (s.length > 8192) { no(new Error('grande')); req.destroy(); } });
  req.on('end', () => { try { const b = JSON.parse(s || '{}'); ok(b && typeof b === 'object' ? b : {}); } catch (e) { no(e); } });
});

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x'); // lanza error con direcciones como «//»
    if (req.method === 'GET' && url.pathname === '/api/live') {
      const entry = rooms.get(url.searchParams.get('pin')), token = url.searchParams.get('token');
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', 'X-Accel-Buffering': 'no' });
      if (!entry || !entry.room.has(token)) return res.end('event: gone\ndata: {}\n\n');
      const p = entry.room.byToken(token), c = { res, token };
      entry.clients.add(c);
      const beat = setInterval(() => res.write(': ok\n\n'), 20000);
      res.on('close', () => {
        clearInterval(beat);
        entry.clients.delete(c);
        if (p && ![...entry.clients].some(o => entry.room.byToken(o.token) === p)) entry.room.setOnline(p.id, false);
        if (!p && ![...entry.clients].some(o => o.token === token)) entry.room.setStage(false);
      });
      if (p) entry.room.setOnline(p.id, true); else entry.room.setStage(true);
      return;
    }
    if (req.method === 'GET' && url.pathname === '/api/info') return json(res, 200, { url: publicUrl() });
    if (req.method === 'POST' && url.pathname.startsWith('/api/')) {
      const b = await readBody(req), entry = rooms.get(String(b.pin));
      if (url.pathname === '/api/create') {
        const h = hit('crear ' + ipOf(req), 3600000);
        if (h.n >= MAX_CREATE) return json(res, 429, { error: 'Creaste muchas salas seguidas. Espera una hora.' });
        if (rooms.size >= MAX_ROOMS) return json(res, 503, { error: 'Hay demasiadas salas abiertas.' });
        h.n++;
        let pin; do pin = String(crypto.randomInt(100000, 1000000)); while (rooms.has(pin));
        const e = add(pin, h => Room.create(b, pin, h));
        save();
        return json(res, 200, { pin, token: e.room.d.hostToken });
      }
      if (url.pathname === '/api/claim') return json(res, 200, { state: entry ? entry.room.claimState(String(b.token)) : 'no' });
      if (url.pathname === '/api/join' || url.pathname === '/api/recover') {
        const h = hit('pin ' + ipOf(req), 600000);
        if (h.n >= MAX_BAD_PINS) return json(res, 429, { error: 'Demasiados intentos. Espera unos minutos.' });
        if (!entry) { h.n++; return json(res, 404, { error: 'No existe una sala con ese PIN.' }); }
        const r = url.pathname === '/api/join' ? entry.room.join(b) : entry.room.recover(b);
        if (r.error && url.pathname === '/api/recover') h.n++;
        return json(res, r.error ? 400 : 200, r);
      }
      if (url.pathname === '/api/act' && b.type === 'destroy' && entry && b.token === entry.room.d.hostToken) { drop(entry.room.d.pin); save(true); return json(res, 200, { ok: true }); }
      // Misma respuesta si falla el PIN o la clave: así no sirve para averiguar qué PIN existen.
      if (url.pathname === '/api/act') { const r = entry ? entry.room.act(String(b.token), String(b.type), b.data || {}) : { error: 'Acción no permitida.' }; return json(res, r.error ? 400 : 200, r); }
    }
    const file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
    if (req.method === 'GET' && FILES.has(file)) {
      res.writeHead(200, { 'Content-Type': (TYPES[path.extname(file)] || 'text/plain') + '; charset=utf-8', 'Cache-Control': 'no-cache', 'Referrer-Policy': 'no-referrer' });
      return fs.createReadStream(path.join(__dirname, 'public', file)).pipe(res);
    }
    json(res, 404, { error: 'No encontrado.' });
  } catch { if (!res.headersSent) json(res, 400, { error: 'Solicitud no válida.' }); else res.end(); }
});

for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { try { save(true); } finally { process.exit(0); } });
server.listen(PORT, () => console.log(`\nAmigo secreto listo\n  Anfitrión:  http://localhost:${PORT}\n  Celulares:  ${publicUrl()}\n`));
