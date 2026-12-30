const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const { spawn } = require('child_process');
const PORT = 20000 + Math.floor(Math.random() * 20000), HOST = `http://127.0.0.1:${PORT}`;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'amigo-')), DATA_FILE = path.join(dir, 'salas.json');
const sala = (pin, dias, players) => ({ pin, hostToken: 'h' + pin, createdAt: Date.now() - dias * 864e5, phase: 'lobby', name: 'x', budget: '', date: '', players, excl: [], quiz: null, order: [], step: 0 });
const ana = { id: 'a', token: 'ta', name: 'Ana', avatar: 0, fact: '', wishes: [], score: 0, opened: false, to: null };
const DB = DATA_FILE.replace('.json', '.db');
const disk = f => ['', '-wal'].map(x => { try { return fs.readFileSync(f + x, 'latin1'); } catch { return ''; } }).join('');
const CLAVE = 'clave-de-prueba-123';
let proc;
const boot = async env => {
  const p = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, ...env } });
  await new Promise((ok, no) => { p.stdout.once('data', ok); p.once('exit', () => no(new Error('el servidor no arrancó'))); });
  return p;
};

test.before(async () => {
  fs.writeFileSync(DATA_FILE, JSON.stringify([sala('111111', 5, []), sala('222222', 5, [ana]), sala('333333', 91, [ana])]));
  proc = await boot({ PORT, DATA_FILE, PUBLIC_URL: 'https://ejemplo.com/', TRUST_PROXY: '1', ADMIN_KEY: CLAVE });
});
test.after(async () => { const end = new Promise(ok => proc.once('exit', ok)); proc.kill(); await end; fs.rmSync(dir, { recursive: true, force: true }); });

const raw = p => new Promise((ok, no) => http.get({ host: '127.0.0.1', port: PORT, path: p }, r => { r.resume(); ok(r.statusCode); }).on('error', no));
const post = async (p, body, ip) => { const r = await fetch(HOST + '/api/' + p, { method: 'POST', headers: { 'X-Forwarded-For': ip }, body: JSON.stringify(body) }); return { code: r.status, ...await r.json() }; };

test('una dirección inválida no tumba el servidor', async () => {
  assert.equal(await raw('//'), 400);
  assert.equal(await raw('//?pin=123456'), 400);
  assert.equal(await raw('/'), 200);
});
test('PUBLIC_URL se usa sin la barra final', async () => {
  assert.equal((await (await fetch(HOST + '/api/info')).json()).url, 'https://ejemplo.com');
});
test('se borran las salas viejas y las vacías, no las que tienen gente', async () => {
  assert.equal((await post('join', { pin: '111111', name: 'B' }, '9.0.0.1')).code, 404);
  assert.equal((await post('join', { pin: '333333', name: 'B' }, '9.0.0.1')).code, 404);
  assert.equal((await post('join', { pin: '222222', name: 'B' }, '9.0.0.1')).code, 200);
});
test('límite de salas por IP, aunque falsifique la cabecera', async () => {
  for (let i = 0; i < 15; i++) assert.equal((await post('create', {}, `${i}.1.1.1, 9.0.0.2`)).code, 200);
  assert.equal((await post('create', {}, '77.1.1.1, 9.0.0.2')).code, 429);
  assert.equal((await post('create', {}, '9.0.0.3')).code, 200);
});
test('límite de PIN equivocados, y act no revela qué PIN existen', async () => {
  for (let i = 0; i < 30; i++) assert.equal((await post('join', { pin: '1', name: 'B' }, '9.0.0.4')).code, 404);
  assert.equal((await post('join', { pin: '222222', name: 'C' }, '9.0.0.4')).code, 429);
  assert.equal((await post('join', { pin: '222222', name: 'C' }, '9.0.0.5')).code, 200);
  assert.deepEqual(await post('act', { pin: '1', token: 'x', type: 'draw' }, '9.0.0.4'), await post('act', { pin: '222222', token: 'x', type: 'draw' }, '9.0.0.4'));
});
test('TRUST_PROXY acepta otra cabecera (x-real-ip en Railway)', async () => {
  const p = await boot({ PORT: PORT + 1, DATA_FILE: path.join(dir, 'otra.json'), PUBLIC_URL: '', TRUST_PROXY: 'X-Real-IP' });
  try {
    const crear = async (real, xff) => (await fetch(`http://127.0.0.1:${PORT + 1}/api/create`, { method: 'POST', headers: { 'X-Real-IP': real, 'X-Forwarded-For': xff }, body: '{}' })).status;
    for (let i = 0; i < 15; i++) assert.equal(await crear('9.0.0.1', '1.1.1.' + i), 200);
    assert.equal(await crear('9.0.0.1', '1.1.1.99'), 429);
    assert.equal(await crear('9.0.0.2', '1.1.1.99'), 200);
  } finally { const end = new Promise(ok => p.once('exit', ok)); p.kill(); await end; }
});
test('solo el anfitrión borra la sala, y se borra también del disco', async () => {
  const s = await post('create', {}, '9.0.0.8'), j = await post('join', { pin: s.pin, name: 'Eva' }, '9.0.0.8');
  assert.equal((await post('act', { pin: s.pin, token: j.token, type: 'destroy' }, '9.0.0.8')).code, 400);
  assert.equal((await post('act', { pin: s.pin, token: s.token, type: 'destroy' }, '9.0.0.8')).code, 200);
  assert.equal((await post('join', { pin: s.pin, name: 'Leo' }, '9.0.0.8')).code, 404);
  assert(!disk(DB).includes(s.token) && !disk(DB).includes(j.token));
});
test('copias: recupera las salas si el archivo se daña o falta, y no arranca vacío si no hay copia', async () => {
  const d = path.join(dir, 'c'), file = path.join(d, 'salas.json'), cop = path.join(d, 'copias'), env = { PORT: PORT + 2, DATA_FILE: file };
  const run = async f => { const p = await boot(env); try { await f(); } finally { const end = new Promise(ok => p.once('exit', ok)); p.kill(); await end; } };
  const hay = async () => (await (await fetch(`http://127.0.0.1:${PORT + 2}/api/join`, { method: 'POST', body: JSON.stringify({ pin: '222222', name: 'Ana' }) })).json()).known;
  const until = async f => { for (let i = 0; i < 60; i++) { if (f()) return; await new Promise(ok => setTimeout(ok, 50)); } assert.fail('no llegó'); };
  const name = h => `salas-${new Date(Date.now() - h * 36e5).toISOString().slice(0, 13)}.json.gz`;
  fs.mkdirSync(cop, { recursive: true });
  fs.writeFileSync(file, JSON.stringify([sala('222222', 1, [ana])]));
  const viejas = [200, 72, 73, 2].map(name).concat('otro.txt'); viejas.forEach(f => fs.writeFileSync(path.join(cop, f), 'x'));
  await run(async () => { await until(() => fs.existsSync(path.join(cop, name(0))) && !fs.existsSync(path.join(cop, viejas[0]))); });
  const left = fs.readdirSync(cop); assert(left.includes(viejas[3]) && left.includes('otro.txt') && !left.includes(viejas[0]));
  const db = path.join(d, 'salas.db'), wipe = () => ['', '-wal', '-shm'].forEach(x => fs.rmSync(db + x, { force: true }));
  assert(!fs.existsSync(file) && fs.existsSync(file + '.antes')); // ya se importó
  await run(async () => assert.equal(await hay(), true)); // arranque normal
  wipe(); fs.writeFileSync(db, 'esto no es una base de datos'.repeat(9)); await run(async () => assert.equal(await hay(), true)); // dañada
  assert(fs.readFileSync(db + '.danada', 'utf8').startsWith('esto no es'));
  wipe(); await run(async () => assert.equal(await hay(), true)); // falta
  wipe(); fs.writeFileSync(file, '[{"pin":"2222'); await run(async () => assert.equal(await hay(), true)); // archivo anterior dañado
  fs.writeFileSync(file, '[]'); fs.utimesSync(file, 1, 1); await run(async () => assert.equal(await hay(), true)); // un archivo más viejo que la base se ignora
  fs.writeFileSync(file, '[]'); fs.utimesSync(file, new Date(), new Date(Date.now() + 5000)); await run(async () => assert.notEqual(await hay(), true)); // uno más nuevo manda
  fs.rmSync(cop, { recursive: true }); wipe();
  fs.writeFileSync(db, 'rota'.repeat(99)); await assert.rejects(boot(env)); assert.equal(fs.readFileSync(db, 'utf8'), 'rota'.repeat(99)); // sin copias no se toca nada
  wipe(); fs.writeFileSync(file, 'roto'); await assert.rejects(boot(env)); assert.equal(fs.readFileSync(file, 'utf8'), 'roto');
});
test('guarda en disco aunque la actividad no pare', async () => {
  const s = await post('create', {}, '9.0.0.20'), j = await post('join', { pin: s.pin, name: 'Eva' }, '9.0.0.20');
  const end = Date.now() + 2500; let ok = false;
  while (!ok && Date.now() < end) { await post('act', { pin: s.pin, token: j.token, type: 'profile', data: { fact: 'sin parar' } }, '9.0.0.20'); ok = disk(DB).includes(j.token); }
  assert(ok);
});
test('si el proceso muere de golpe no se pierde lo guardado', async () => {
  const f = path.join(dir, 'golpe.json'), env = { PORT: PORT + 3, DATA_FILE: f }, call = async (p, b) => (await fetch(`http://127.0.0.1:${PORT + 3}/api/${p}`, { method: 'POST', body: JSON.stringify(b) })).json();
  let p = await boot(env); const s = await call('create', {}); await call('join', { pin: s.pin, name: 'Eva' });
  await new Promise(ok => setTimeout(ok, 1400));
  let end = new Promise(ok => p.once('exit', ok)); p.kill('SIGKILL'); await end;
  p = await boot(env); assert.equal((await call('join', { pin: s.pin, name: 'Eva' })).known, true);
  end = new Promise(ok => p.once('exit', ok)); p.kill(); await end;
});
test('panel: solo con la clave, solo totales y con límite de intentos', async () => {
  const ok = await post('stats', { key: CLAVE }, '9.0.0.30');
  assert(ok.code === 200 && ok.rooms > 0 && ok.people > 0 && ok.blocked > 0 && !JSON.stringify(ok).includes('Ana'));
  for (let i = 0; i < 10; i++) assert.equal((await post('stats', { key: ['mala', null, '', {}][i % 4] }, '9.0.0.31')).code, 403);
  assert.equal((await post('stats', { key: CLAVE }, '9.0.0.31')).code, 429);
  const p = await boot({ PORT: PORT + 4, DATA_FILE: path.join(dir, 'panel.json'), ADMIN_KEY: 'corta' });
  try { assert.equal((await fetch(`http://127.0.0.1:${PORT + 4}/api/stats`, { method: 'POST', body: '{"key":"corta"}' })).status, 404); } finally { const end = new Promise(ok => p.once('exit', ok)); p.kill(); await end; }
});
test('frenos: acciones por persona y pantallas abiertas por persona', async () => {
  const s = await post('create', {}, '9.0.0.40'), a = await post('join', { pin: s.pin, name: 'A' }, '9.0.0.40'), b = await post('join', { pin: s.pin, name: 'B' }, '9.0.0.40');
  const codes = await Promise.all(Array.from({ length: 70 }, () => post('act', { pin: s.pin, token: a.token, type: 'mute' }, '9.0.0.40').then(r => r.code)));
  assert.equal(codes.filter(c => c === 200).length, 60); assert.equal(codes.filter(c => c === 429).length, 10);
  assert.equal((await post('act', { pin: s.pin, token: b.token, type: 'mute' }, '9.0.0.40')).code, 200);
  const cs = [], live = async () => { const c = new AbortController(); cs.push(c); return (await fetch(`${HOST}/api/live?pin=${s.pin}&token=${b.token}`, { signal: c.signal })).status; };
  for (let i = 0; i < 6; i++) assert.equal(await live(), 200);
  assert.equal(await live(), 429);
  cs.forEach(c => c.abort()); await new Promise(ok => setTimeout(ok, 200));
  assert.equal(await live(), 200); cs.at(-1).abort();
  await new Promise(ok => setTimeout(ok, 200)); assert.equal((await post('stats', { key: CLAVE }, '9.0.0.41')).screens, 0);
});
test('las páginas de privacidad y panel cargan', async () => { for (const p of ['/privacidad.html', '/panel.html', '/panel.js']) assert.equal(await raw(p), 200); });
test('con la clave del panel se recupera el acceso de anfitrión', async () => {
  const s = await post('create', {}, '9.0.0.30');
  assert.equal((await post('host', { pin: s.pin, key: 'otra' }, '9.0.0.88')).code, 403);
  assert.equal((await post('host', { pin: s.pin }, '9.0.0.88')).code, 403);
  assert.equal((await post('host', { pin: '000000', key: CLAVE }, '9.0.0.88')).code, 404);
  assert.equal((await post('host', { pin: s.pin, key: CLAVE }, '9.0.0.88')).token, s.token);
});
