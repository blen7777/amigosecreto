const test = require('node:test'), assert = require('node:assert'), crypto = require('crypto');
const { Room, pair } = require('../public/engine.js');
const rand = n => crypto.randomInt(n);
const hooks = { rand, id: () => crypto.randomBytes(16).toString('hex'), changed() {} };

function sala(n) {
  const r = Room.create({ name: 'x' }, '123456', hooks), host = r.d.hostToken;
  const t = Array.from({ length: n }, (_, i) => r.join({ name: 'P' + i, avatar: i }).token);
  t.forEach((k, i) => { r.online.add(r.byToken(k).id); r.act(k, 'profile', { fact: 'dato ' + i, wishes: ['deseo ' + i] }); });
  return { r, host, t };
}

test('nadie se toca a sí mismo, todos dan y reciben una vez, se respetan restricciones', () => {
  for (let k = 0; k < 3000; k++) {
    const ids = Array.from({ length: 4 + k % 20 }, (_, i) => 'p' + i), ex = [['p0', 'p1'], ['p2', 'p3']], to = pair(ids, ex, rand);
    assert.equal(new Set(Object.values(to)).size, ids.length);
    for (const [a, b] of Object.entries(to)) { assert.notEqual(a, b); assert(!ex.some(e => e.includes(a) && e.includes(b))); }
  }
});
test('encuentra la única solución y detecta lo imposible', () => {
  const ids = ['a', 'b', 'c', 'd'];
  assert.deepEqual(pair(ids, [['a', 'c'], ['a', 'd'], ['b', 'c'], ['b', 'd']], rand), { a: 'b', b: 'a', c: 'd', d: 'c' });
  assert.equal(pair(ids, [['a', 'b'], ['a', 'c'], ['a', 'd']], rand), null);
  const big = Array.from({ length: 40 }, (_, i) => 'p' + i), ex = []; // solo queda permitido p(2k)<->p(2k+1)
  for (let i = 0; i < 40; i++) for (let j = i + 1; j < 40; j++) if (!(i % 2 === 0 && j === i + 1)) ex.push(['p' + i, 'p' + j]);
  assert.equal(pair(big, ex, rand).p0, 'p1');
});
test('el reparto es uniforme (4 personas: 9 sorteos posibles)', () => {
  const c = {}, N = 45000;
  for (let i = 0; i < N; i++) { const k = JSON.stringify(Object.values(pair(['a', 'b', 'c', 'd'], [], rand))); c[k] = (c[k] || 0) + 1; }
  assert.equal(Object.keys(c).length, 9);
  Object.values(c).forEach(v => assert(Math.abs(v - N / 9) < 400, String(v)));
});
test('las parejas no se filtran al anfitrión ni a otros jugadores', () => {
  const { r, host, t } = sala(5);
  r.act(host, 'draw'); clearTimeout(r.timer); r.d.phase = 'drawn';
  const h = JSON.stringify(r.view(host));
  assert(!h.includes('"to"') && !h.includes('deseo') && !h.includes('token') && !h.includes('friend'));
  assert.equal(r.view(t[0]).friend, undefined);
  r.act(t[0], 'open');
  assert.equal(r.view(t[0]).friend.id, r.byToken(t[0]).to);
  assert.equal(r.view(t[1]).friend, undefined);
  assert(r.act(t[0], 'draw').error && r.act('falso', 'draw').error && r.act(host, 'open').error);
});
test('partida completa: ronda, puntos, sorteo y revelación', () => {
  const { r, host, t } = sala(4);
  assert(r.act(host, 'quiz').ok);
  for (let i = 0; i < 4; i++) {
    const q = r.d.quiz, a = q.rounds[i].author;
    assert(!('author' in r.view(t[0]).quiz));
    t.filter(k => r.byToken(k).id !== a).forEach(k => assert(r.act(k, 'answer', { id: a }).ok));
    assert.equal(r.d.phase, 'answer');
    r.act(host, 'next');
  }
  assert.equal(r.d.phase, 'podium');
  assert(r.d.players.every(p => p.score > 2900 && p.score <= 3000));
  r.act(host, 'draw'); clearTimeout(r.timer); r.d.phase = 'drawn';
  r.act(host, 'finale');
  let n = 0; while (r.act(host, 'reveal').ok) n++;
  assert.equal(n, 8); assert.equal(r.view(host).finale.pairs.length, 4);
});

test('un clic tardío o doble no se salta pantallas', () => {
  const { r, host } = sala(4);
  r.act(host, 'quiz');
  r.closeQuestion(); // el reloj vence justo antes del clic en «Cerrar respuestas»
  r.act(host, 'next', { from: 'question1' });
  assert.equal(r.d.phase, 'answer'); assert.equal(r.d.quiz.i, 0);
  r.act(host, 'next', { from: 'answer1' }); r.act(host, 'next', { from: 'answer1' });
  assert.equal(r.d.phase, 'question'); assert.equal(r.d.quiz.i, 1);
  clearTimeout(r.timer);
  r.d.phase = 'podium';
  r.act(host, 'draw'); clearTimeout(r.timer); r.d.phase = 'drawn'; r.act(host, 'finale');
  r.act(host, 'reveal', { from: 'paso0' }); r.act(host, 'reveal', { from: 'paso0' });
  assert.equal(r.view(host).finale.step, 1);
});

test('volver a entrar: el anfitrión aprueba sin ver la clave y el celular anterior queda fuera', () => {
  const { r, host, t } = sala(4);
  r.act(host, 'draw'); clearTimeout(r.timer); r.d.phase = 'drawn';
  const p = r.byToken(t[0]), to = p.to;
  assert(r.join({ name: 'p0' }).known); assert(r.recover({ name: 'Nadie' }).error);
  const c = r.recover({ name: 'p0' }), v = r.view(host);
  assert.equal(v.claims[0].code, c.code); assert(!JSON.stringify(v).includes(c.token));
  assert.equal(r.claimState(c.token), 'wait'); assert.equal(r.view(c.token), null);
  assert(r.act(t[1], 'grant', { id: v.claims[0].id }).error);
  assert(r.act(host, 'grant', { id: v.claims[0].id }).ok);
  assert.equal(r.claimState(c.token), 'ok'); assert.equal(r.view(t[0]), null);
  assert.equal(r.byToken(c.token), p); assert.equal(p.to, to); assert.equal(r.view(host).claims.length, 0);
});
test('las solicitudes se rechazan, vencen y tienen límite', () => {
  const { r, host } = sala(3), c = r.recover({ name: 'P0' });
  r.act(host, 'deny', { id: r.view(host).claims[0].id }); assert.equal(r.claimState(c.token), 'no');
  const old = r.recover({ name: 'P0' }), id = r.view(host).claims[0].id;
  r.claims[0].at -= 31 * 60000; assert.equal(r.claimState(old.token), 'no'); assert(r.act(host, 'grant', { id }).error);
  for (let i = 0; i < 3; i++) assert(r.recover({ name: 'P1' }).token);
  assert(r.recover({ name: 'P1' }).error); assert(r.recover({ name: 'P2' }).token);
});

test('pistas: anónimas, ocultas para el anfitrión y los demás, y se pueden silenciar', () => {
  const { r, host, t } = sala(4);
  r.act(host, 'draw'); clearTimeout(r.timer); r.d.phase = 'drawn';
  const g = r.byToken(t[0]), rec = r.player(g.to), otros = r.d.players.filter(p => p !== g && p !== rec);
  assert(r.act(g.token, 'note', { text: 'hola' }).error); // aún no abre su regalo
  r.d.players.forEach(p => r.act(p.token, 'open'));
  assert(r.act(rec.token, 'note', { side: 'in', text: 'quién eres' }).error); // no puede empezar quien recibe
  assert(r.act(g.token, 'note', { text: 'PISTA secreta' }).ok);
  const box = r.view(rec.token).notesIn;
  assert.deepEqual(box, { list: [{ mine: false, text: 'PISTA secreta' }], unread: 1, closed: false });
  [host, ...otros.map(p => p.token)].forEach(k => assert(!JSON.stringify(r.view(k)).includes('PISTA')));
  r.act(rec.token, 'seen', { side: 'in' }); assert.equal(r.view(rec.token).notesIn.unread, 0);
  assert(r.act(rec.token, 'note', { side: 'in', text: 'jaja' }).ok);
  assert.equal(r.view(g.token).notesOut.unread, 1);
  r.act(rec.token, 'mute'); assert(r.act(g.token, 'note', { text: 'otra' }).error); r.act(rec.token, 'mute');
  for (let i = 0; i < 19; i++) assert(r.act(g.token, 'note', { text: 'n' + i }).ok);
  assert(r.act(g.token, 'note', { text: 'de más' }).error);
  r.act(host, 'reopen'); assert(!JSON.stringify(r.d).includes('PISTA'));
});
test('reacciones: llegan con nombre, tienen freno y no reenvían el estado', () => {
  const { r, t } = sala(3), got = []; let n = 0;
  r.h = { ...hooks, changed() { n++; }, react: x => got.push(x) };
  r.act(t[0], 'react', { e: 1 }); r.act(t[0], 'react', { e: 1 }); r.act(t[1], 'react', { e: 0 });
  assert.deepEqual(got, [{ e: 1, name: 'P0' }, { e: 0, name: 'P1' }]); assert.equal(n, 0);
  assert(r.act(t[2], 'react', { e: 99 }).error && r.act(t[2], 'react', { e: 'length' }).error);
});
test('una sala guardada antes de las pistas sigue funcionando', () => {
  const { r, host, t } = sala(3);
  r.act(host, 'draw'); clearTimeout(r.timer);
  const d = JSON.parse(JSON.stringify(r.d)); d.players.forEach(p => { ['thread', 'seenIn', 'seenOut', 'muted'].forEach(k => delete p[k]); });
  const v = new Room(d, hooks); t.forEach(k => v.act(k, 'open'));
  assert.equal(v.view(t[0]).notesIn.unread, 0); assert(v.act(t[0], 'note', { text: 'a' }).ok);
});
