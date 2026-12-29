/* Guardado en SQLite (incluido en Node 22.13+). Cada sala es una fila y solo se escriben las que cambiaron.
   Además hace copias comprimidas y, si la base falta o está dañada, recupera las salas de la más nueva.
   createStore(json, get): json = ruta de DATA_FILE; la base va al lado, con extensión .db. get(pin) = datos de la sala, o undefined si se borró. */
const fs = require('fs'), path = require('path'), zlib = require('zlib'), { Readable } = require('stream'), { pipeline } = require('stream/promises');
const { DatabaseSync } = require('node:sqlite');
const DAY = 864e5, COPY = /^salas-(\d{4}-\d\d-\d\d)T(\d\d)\.json\.gz$/;

module.exports = function createStore(json, get) {
  const DB = json.replace(/\.json$/, '') + '.db', COPIES = path.join(path.dirname(json), 'copias'), OLD = json + '.antes';
  const copies = () => { try { return fs.readdirSync(COPIES).filter(f => COPY.test(f)).sort().reverse(); } catch { return []; } }; // la más nueva primero
  const parse = s => { const l = JSON.parse(s); if (!Array.isArray(l)) throw new Error('no es una lista de salas'); return l; };
  const time = f => { try { return fs.statSync(f).mtimeMs; } catch { return 0; } };
  let db, put, del;

  function open() {
    fs.mkdirSync(path.dirname(DB), { recursive: true });
    db = new DatabaseSync(DB);
    try {
      db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA secure_delete=ON; PRAGMA busy_timeout=5000;');
      if (db.prepare('PRAGMA quick_check').get().quick_check !== 'ok') throw Object.assign(new Error('la revisión encontró daños'), { errcode: 11 });
      db.exec('CREATE TABLE IF NOT EXISTS salas (pin TEXT PRIMARY KEY, data TEXT NOT NULL) WITHOUT ROWID');
      fs.chmodSync(DB, 0o600);
    } catch (e) { db.close(); throw e; }
  }
  const ready = () => db.prepare('PRAGMA user_version').get().user_version === 1;
  function tx(fn) {
    db.exec('BEGIN IMMEDIATE');
    try { fn(); db.exec('COMMIT'); } catch (e) { try { db.exec('ROLLBACK'); } catch { /* ya se deshizo */ } throw e; }
  }
  function fill(list) { // reemplaza todo el contenido
    const add = db.prepare('INSERT OR REPLACE INTO salas VALUES (?, ?)');
    tx(() => { db.exec('DELETE FROM salas'); for (const d of list) add.run(d.pin, JSON.stringify(d)); db.exec('PRAGMA user_version=1'); });
  }
  function fromCopies() {
    for (const f of copies()) try {
      const list = parse(zlib.gunzipSync(fs.readFileSync(path.join(COPIES, f))));
      console.error(`Salas recuperadas de la copia ${f}`);
      return list;
    } catch (e) { console.error(`La copia ${f} no sirve:`, e.message); }
    return null;
  }
  function fromJson() { // el archivo de las versiones anteriores
    try { return parse(fs.readFileSync(json, 'utf8')); } catch (e) {
      if (e.code) throw e; // no se puede leer el disco: mejor no arrancar que empezar vacío
      console.error('El archivo de salas está dañado:', e.message);
      const list = fromCopies();
      if (!list) throw new Error(`${json} está dañado y no hay copias. No se modificó.`);
      return list;
    }
  }

  function load() {
    const dbTime = Math.max(time(DB), time(DB + '-wal')); // antes de abrirla
    try { open(); } catch (e) {
      if (![11, 26].includes(e.errcode)) throw e; // solo si de verdad está dañada; un disco lleno o bloqueado no lo es
      console.error('La base de datos está dañada:', e.message);
      const list = fromCopies();
      if (!list) throw new Error(`${DB} está dañada y no hay copias. No se modificó.`);
      for (const x of ['', '-wal', '-shm']) if (fs.existsSync(DB + x)) fs.renameSync(DB + x, `${DB}.danada${x}`);
      open(); fill(list);
    }
    // El archivo anterior se importa la primera vez, o si es más nuevo porque se volvió por un tiempo a una versión anterior.
    if (fs.existsSync(json)) {
      if (!ready() || time(json) > dbTime) { const list = fromJson(); fill(list); console.error(`${list.length} salas pasadas a la base de datos`); }
      fs.renameSync(json, OLD);
    } else if (!ready()) {
      const list = fromCopies();
      if (!list && copies().length) throw new Error(`Falta ${DB} y ninguna copia se puede leer.`);
      fill(list || []); // sin copias: es la primera vez
    }
    put = db.prepare('INSERT INTO salas VALUES (?, ?) ON CONFLICT(pin) DO UPDATE SET data = excluded.data');
    del = db.prepare('DELETE FROM salas WHERE pin = ?');
    return db.prepare('SELECT data FROM salas').all().map(r => JSON.parse(r.data));
  }

  /* ---------- escritura ---------- */
  const dirty = new Set();
  let timer = null, version = 1, copied = 0, copying = false;
  function flush() {
    clearTimeout(timer); timer = null;
    if (!dirty.size) return;
    const pins = [...dirty];
    tx(() => { for (const pin of pins) { const d = get(pin); d ? put.run(pin, JSON.stringify(d)) : del.run(pin); } });
    dirty.clear(); version++;
  }
  const later = () => { timer = timer || setTimeout(() => { try { flush(); } catch (e) { console.error('No se pudo guardar:', e.message); later(); } }, 1000); };
  const save = pin => { dirty.add(pin); later(); }; // como mucho una escritura por segundo; si falla, reintenta
  function erase(pin) { // borra ya, también del registro de SQLite
    dirty.add(pin);
    try { flush(); db.exec('PRAGMA wal_checkpoint(TRUNCATE)'); } catch (e) { console.error('No se pudo borrar todavía:', e.message); later(); }
  }

  /* ---------- copias ----------
     Se actualiza la de la hora en curso (copias/salas-AAAA-MM-DDTHH.json.gz, en UTC) si algo cambió.
     Quedan las de las últimas 24 horas y la última de cada día, por 7 días. */
  async function copy(pins) {
    if (copying) return;
    copying = true;
    try {
      if (version !== copied) {
        const v = version, file = path.join(COPIES, `salas-${new Date().toISOString().slice(0, 13)}.json.gz`);
        function* text() { let sep = '['; for (const pin of pins) { const d = get(pin); if (d) { yield sep + JSON.stringify(d); sep = ',\n'; } } yield sep === '[' ? '[]' : ']'; }
        await fs.promises.mkdir(COPIES, { recursive: true });
        await pipeline(Readable.from(text()), zlib.createGzip(), fs.createWriteStream(file + '.tmp', { mode: 0o600 })); // sala por sala, para no congelar la app
        await fs.promises.rename(file + '.tmp', file);
        copied = v;
      }
      const now = Date.now(), days = new Set();
      for (const f of copies()) {
        const [, day, h] = f.match(COPY), age = now - Date.parse(`${day}T${h}:00:00Z`), first = !days.has(day);
        days.add(day);
        if (age > 7 * DAY || (age > DAY && !first)) await fs.promises.unlink(path.join(COPIES, f));
      }
      if (time(OLD) && now - time(OLD) > 7 * DAY) await fs.promises.unlink(OLD);
    } catch (e) { console.error('No se pudo hacer la copia:', e.message); } finally { copying = false; }
  }
  return { load, save, erase, copy, lastCopy: () => time(path.join(COPIES, copies()[0] || '-')), close() { try { flush(); } finally { db.close(); } } };
};
