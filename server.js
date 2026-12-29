/* Servidor sin dependencias: Node 18+. Estado en vivo por SSE, acciones por POST. */
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto'), zlib = require('zlib');
const { Room, expires } = require('./public/engine.js');

const PORT = process.env.PORT || 3000;
const DATA = process.env.DATA_FILE || path.join(__dirname, 'data', 'salas.json');
const EMPTY_DAYS = 3, MAX_ROOMS = 2000;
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
let saving = null;
function save(now) { // como mucho una escritura por segundo; no se reinicia la espera, o con mucha gente nunca se guardaría
  if (saving && !now) return;
  clearTimeout(saving); saving = null;
  const write = () => {
    fs.mkdirSync(path.dirname(DATA), { recursive: true });
    fs.writeFileSync(DATA + '.tmp', JSON.stringify([...rooms.values()].map(e => e.room.d)), { mode: 0o600 });
    fs.renameSync(DATA + '.tmp', DATA);
  };
  if (now) write(); else saving = setTimeout(() => { saving = null; try { write(); } catch (e) { console.error('No se pudo guardar:', e.message); } }, 1000);
}

/* ---------- copias de seguridad ----------
   Cada 10 minutos, si algo cambió, se actualiza la copia de la hora en curso (copias/salas-AAAA-MM-DDTHH.json.gz, en hora UTC).
   Quedan las de las últimas 24 horas y la última de cada día, por 7 días. */
const COPIES = path.join(path.dirname(DATA), 'copias'), COPY = /^salas-(\d{4}-\d\d-\d\d)T(\d\d)\.json\.gz$/;
const copies = () => { try { return fs.readdirSync(COPIES).filter(f => COPY.test(f)).sort().reverse(); } catch { return []; } }; // la más nueva primero
let copied = 0, copying = false;
async function backup() {
  if (copying) return;
  copying = true;
  try {
    const { mtimeMs } = await fs.promises.stat(DATA);
    if (mtimeMs !== copied) {
      const file = path.join(COPIES, `salas-${new Date().toISOString().slice(0, 13)}.json.gz`);
      const zip = await new Promise((ok, no) => fs.readFile(DATA, (e, raw) => e ? no(e) : zlib.gzip(raw, (e2, z) => e2 ? no(e2) : ok(z))));
      await fs.promises.mkdir(COPIES, { recursive: true });
      await fs.promises.writeFile(file + '.tmp', zip, { mode: 0o600 });
      await fs.promises.rename(file + '.tmp', file);
      copied = mtimeMs;
    }
    const now = Date.now(), days = new Set();
    for (const f of copies()) {
      const [, day, h] = f.match(COPY), age = now - Date.parse(`${day}T${h}:00:00Z`), first = !days.has(day);
      days.add(day);
      if (age > 7 * 864e5 || (age > 864e5 && !first)) await fs.promises.unlink(path.join(COPIES, f));
    }
  } catch (e) { if (e.code !== 'ENOENT') console.error('No se pudo hacer la copia:', e.message); } finally { copying = false; }
}
/* Si el archivo falta o está dañado, se usa la copia más nueva que se pueda leer. */
function load() {
  const parse = s => { const l = JSON.parse(s); if (!Array.isArray(l)) throw new Error('no es una lista de salas'); return l; };
  let broken = false;
  try { return parse(fs.readFileSync(DATA, 'utf8')); } catch (e) {
    broken = e.code !== 'ENOENT';
    if (e.code && broken) throw e; // no se puede leer el disco: mejor no arrancar que empezar vacío y sobrescribir
    if (broken) { console.error('El archivo de salas está dañado:', e.message); fs.copyFileSync(DATA, DATA + '.danado'); }
  }
  for (const f of copies()) try {
    const list = parse(zlib.gunzipSync(fs.readFileSync(path.join(COPIES, f))));
    console.error(`Salas recuperadas de la copia ${f}`);
    return list;
  } catch (e) { console.error(`La copia ${f} no sirve:`, e.message); }
  if (broken) throw new Error('El archivo de salas está dañado y no hay copias. Está guardado como ' + DATA + '.danado');
  return [];
}
for (const d of load()) if (Date.now() < expires(d)) add(d.pin, h => new Room(d, h));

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
    if (now < expires(e.room.d) && (days < EMPTY_DAYS || e.room.d.players.length || e.clients.size)) continue;
    drop(pin); removed = true;
  }
  if (removed) save();
}
sweep();
backup();
setInterval(() => { sweep(); backup(); }, 600000).unref();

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
