/* Servidor sin dependencias: Node 22.13+. Estado en vivo por SSE, acciones por POST. */
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto');
const { Room, expires } = require('./public/engine.js'), createStore = require('./store.js');

const PORT = process.env.PORT || 3000;
const DATA = process.env.DATA_FILE || path.join(__dirname, 'data', 'salas.json');
const EMPTY_DAYS = 3, MAX_ROOMS = +process.env.MAX_ROOMS || 20000;
// Por dirección IP: salas cada 5 horas, ingresos por hora, PIN equivocados cada 10 minutos y pantallas abiertas a la vez.
// Son amplios porque una oficina, o muchos celulares con datos móviles, pueden compartir la misma IP.
const MAX_CREATE = 15, MAX_JOINS = 300, MAX_BAD_PINS = 30, MAX_LIVE_IP = 500;
const MAX_LIVE = 9000, MAX_LIVE_USER = 6, MAX_ACTS = 60; // pantallas abiertas en total y por persona; acciones por persona cada 10 segundos
const MAX_BUFFER = 1e6; // bytes sin entregar a un celular que dejó de leer
const ADMIN_KEY = (process.env.ADMIN_KEY || '').trim(); // sin ella (o si es corta) no hay panel de uso
const rooms = new Map(); // pin -> { room, clients:Set<{res, token, pid}> }
const store = createStore(DATA, pin => rooms.has(pin) ? rooms.get(pin).room.d : undefined);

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
    changed: (keep = true) => { if (rooms.get(pin) === entry) { push(entry); if (keep) store.save(pin); } },
    react: r => { for (const c of entry.clients) if (c.token === entry.room.d.hostToken) send(c, `event: react\ndata: ${JSON.stringify(r)}\n\n`); },
  });
  rooms.set(pin, entry);
  return entry;
}
function send(c, text) {
  if (c.res.writableLength > MAX_BUFFER) c.res.destroy(); // al volver a conectarse recibe el estado completo
  else c.res.write(text);
}
function push(entry) {
  for (const c of [...entry.clients]) {
    const v = entry.room.view(c.token);
    if (v) send(c, `data: ${JSON.stringify(v)}\n\n`);
    else { c.res.write('event: gone\ndata: {}\n\n'); entry.clients.delete(c); c.res.end(); }
  }
}
function drop(pin) {
  const e = rooms.get(pin);
  rooms.delete(pin);
  clearTimeout(e.room.timer);
  for (const c of e.clients) c.res.end('event: gone\ndata: {}\n\n');
}
for (const d of store.load()) if (Date.now() < expires(d)) add(d.pin, h => new Room(d, h)); else store.save(d.pin);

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
let blocked = 0; // solicitudes frenadas por los límites desde que arrancó
const live = { all: 0, max: 0, ip: new Map() };
function stats() {
  const o = { rooms: rooms.size, maxRooms: MAX_ROOMS, people: 0, drawn: 0, today: 0, online: 0, activeRooms: 0, blocked, screens: live.all, maxScreens: live.max, up: Math.round(process.uptime()), mb: Math.round(process.memoryUsage().rss / 1e6), copy: store.lastCopy() };
  for (const { room: { d, online }, clients } of rooms.values()) {
    o.people += d.players.length; o.online += online.size;
    if (clients.size) o.activeRooms++;
    if (d.phase === 'drawn' || d.phase === 'finale') o.drawn++;
    if (Date.now() - d.createdAt < 864e5) o.today++;
  }
  return o;
}
const digest = s => crypto.createHash('sha256').update(String(s)).digest();
function sweep() {
  const now = Date.now();
  for (const [k, h] of hits) if (h.until < now) hits.delete(k);
  for (const [pin, e] of rooms) {
    const days = (now - e.room.d.createdAt) / 864e5;
    if (now < expires(e.room.d) && (days < EMPTY_DAYS || e.room.d.players.length || e.clients.size)) continue;
    drop(pin); store.save(pin);
  }
}
sweep();
store.copy(rooms.keys());
setInterval(() => { sweep(); store.copy(rooms.keys()); }, 600000).unref();

/* ---------- http ---------- */
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2' };
const FILES = new Set(fs.readdirSync(path.join(__dirname, 'public')));
const json = (res, code, body) => { if (code === 429) blocked++; res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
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
      const ip = ipOf(req), mine = live.ip.get(ip) || 0;
      if (live.all >= MAX_LIVE || mine >= MAX_LIVE_IP || (entry && [...entry.clients].filter(o => o.token === token).length >= MAX_LIVE_USER)) return json(res, 429, { error: 'Demasiadas conexiones.' });
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', 'X-Accel-Buffering': 'no' });
      if (!entry || !entry.room.has(token)) return res.end('event: gone\ndata: {}\n\n');
      const p = entry.room.byToken(token), c = { res, token };
      entry.clients.add(c);
      live.ip.set(ip, mine + 1); live.max = Math.max(live.max, ++live.all);
      const beat = setInterval(() => res.write(': ok\n\n'), 20000);
      res.on('close', () => {
        clearInterval(beat);
        entry.clients.delete(c);
        live.all--;
        const n = live.ip.get(ip) - 1; if (n) live.ip.set(ip, n); else live.ip.delete(ip);
        if (p && ![...entry.clients].some(o => entry.room.byToken(o.token) === p)) entry.room.setOnline(p.id, false);
        if (!p && ![...entry.clients].some(o => o.token === token)) entry.room.setStage(false);
      });
      if (p) entry.room.setOnline(p.id, true); else entry.room.setStage(true);
      return;
    }
    if (req.method === 'GET' && url.pathname === '/api/info') return json(res, 200, { url: publicUrl() });
    if (req.method === 'POST' && url.pathname.startsWith('/api/')) {
      const b = await readBody(req), entry = rooms.get(String(b.pin));
      if ((url.pathname === '/api/stats' || url.pathname === '/api/host') && ADMIN_KEY.length >= 16) {
        const h = hit('panel ' + ipOf(req), 600000);
        if (h.n >= 10) return json(res, 429, { error: 'Demasiados intentos. Espera unos minutos.' });
        if (!crypto.timingSafeEqual(digest(b.key), digest(ADMIN_KEY))) { h.n++; return json(res, 403, { error: 'Clave incorrecta.' }); }
        if (url.pathname === '/api/stats') return json(res, 200, stats());
        // Para quien administra el sitio y perdió el navegador donde creó su sala.
        return entry ? json(res, 200, { token: entry.room.d.hostToken }) : json(res, 404, { error: 'No existe una sala con ese PIN.' });
      }
      if (url.pathname === '/api/create') {
        const h = hit('crear ' + ipOf(req), 5 * 3600000);
        if (h.n >= MAX_CREATE) return json(res, 429, { error: 'Se crearon muchas salas desde esta red. Intenta de nuevo en unas horas.' });
        if (rooms.size >= MAX_ROOMS) return json(res, 503, { error: 'Estamos llenos por ahora. Intenta más tarde.' });
        h.n++;
        let pin; do pin = String(crypto.randomInt(100000, 1000000)); while (rooms.has(pin));
        const e = add(pin, h => Room.create(b, pin, h));
        store.save(pin);
        return json(res, 200, { pin, token: e.room.d.hostToken });
      }
      if (url.pathname === '/api/claim') return json(res, 200, { state: entry ? entry.room.claimState(String(b.token)) : 'no' });
      if (url.pathname === '/api/join' || url.pathname === '/api/recover') {
        const h = hit('pin ' + ipOf(req), 600000);
        if (h.n >= MAX_BAD_PINS) return json(res, 429, { error: 'Demasiados intentos. Espera unos minutos.' });
        if (!entry) { h.n++; return json(res, 404, { error: 'No existe una sala con ese PIN.' }); }
        const joins = hit('entrar ' + ipOf(req), 3600000);
        if (joins.n >= MAX_JOINS) return json(res, 429, { error: 'Entró mucha gente desde esta red. Espera un rato.' });
        const r = url.pathname === '/api/join' ? entry.room.join(b) : entry.room.recover(b);
        if (r.error && url.pathname === '/api/recover') h.n++;
        if (!r.error) joins.n++;
        return json(res, r.error ? 400 : 200, r);
      }
      if (url.pathname === '/api/act' && b.type === 'destroy' && entry && b.token === entry.room.d.hostToken) { drop(entry.room.d.pin); store.erase(entry.room.d.pin); return json(res, 200, { ok: true }); }
      if (url.pathname === '/api/act' && entry && entry.room.has(String(b.token))) {
        const h = hit('acto ' + b.token, 10000);
        if (++h.n > MAX_ACTS) return json(res, 429, { error: 'Vas muy rápido. Espera unos segundos.' });
      }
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

for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { try { store.close(); } finally { process.exit(0); } });
server.listen(PORT, () => console.log(`\nAmigo secreto listo\n  Anfitrión:  http://localhost:${PORT}\n  Celulares:  ${publicUrl()}\n`));
