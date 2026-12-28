/* Servidor sin dependencias: Node 18+. Estado en vivo por SSE, acciones por POST. */
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto');
const { Room } = require('./public/engine.js');

const PORT = process.env.PORT || 3000;
const DATA = process.env.DATA_FILE || path.join(__dirname, 'data', 'salas.json');
const KEEP_DAYS = 90, MAX_ROOMS = 2000;
const rooms = new Map(); // pin -> { room, clients:Set<{res, token, pid}> }

const lan = () => {
  const all = Object.values(os.networkInterfaces()).flat().filter(i => i.family === 'IPv4' && !i.internal).map(i => i.address);
  return all.find(a => a.startsWith('192.168.')) || all.find(a => a.startsWith('10.')) || all[0];
};
const publicUrl = () => process.env.PUBLIC_URL || (lan() ? `http://${lan()}:${PORT}` : `http://localhost:${PORT}`);

/* ---------- salas ---------- */
function add(pin, make) {
  const entry = { clients: new Set() };
  entry.room = make({
    rand: n => crypto.randomInt(n),
    id: () => crypto.randomBytes(16).toString('hex'),
    changed: () => { if (rooms.has(pin)) { push(entry); save(); } },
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
  const url = new URL(req.url, 'http://x');
  try {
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
        if (p && ![...entry.clients].some(o => o.token === token)) entry.room.setOnline(p.id, false);
      });
      if (p) entry.room.setOnline(p.id, true); else res.write(`data: ${JSON.stringify(entry.room.view(token))}\n\n`);
      return;
    }
    if (req.method === 'GET' && url.pathname === '/api/info') return json(res, 200, { url: publicUrl() });
    if (req.method === 'POST' && url.pathname.startsWith('/api/')) {
      const b = await readBody(req), entry = rooms.get(String(b.pin));
      if (url.pathname === '/api/create') {
        if (rooms.size >= MAX_ROOMS) return json(res, 503, { error: 'Hay demasiadas salas abiertas.' });
        let pin; do pin = String(crypto.randomInt(100000, 1000000)); while (rooms.has(pin));
        const e = add(pin, h => Room.create(b, pin, h));
        save();
        return json(res, 200, { pin, token: e.room.d.hostToken });
      }
      if (!entry) return json(res, 404, { error: 'No existe una sala con ese PIN.' });
      if (url.pathname === '/api/join') { const r = entry.room.join(b); return json(res, r.error ? 400 : 200, r); }
      if (url.pathname === '/api/act') { const r = entry.room.act(String(b.token), String(b.type), b.data || {}); return json(res, r.error ? 400 : 200, r); }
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
