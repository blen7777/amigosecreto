/* Demo sin servidor: el mismo motor corre en esta página, con jugadores de ejemplo que responden solos. */
{
  const A = window.AmigoSecreto, $ = id => document.getElementById(id);
  const BOTS = [['Karla', 0, 'Sé bailar tango, pero solo con el lado izquierdo', ['Una planta pequeña', 'Té de jengibre']], ['Mauricio', 3, 'Perdí un zapato en el volcán de Santa Ana', ['Audífonos sencillos']],
    ['Sofía', 6, 'Mi gata tiene más seguidores que yo', ['Rompecabezas de 1000 piezas', 'Velas']], ['Diego', 2, 'Aprendí a nadar a los 27', ['Una gorra', 'Salsa picante rara']], ['Lucía', 10, 'Colecciono servilletas de restaurantes', ['Cuaderno sin rayas']]];
  let stops = [], timers = [];
  const bytes = () => [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');

  function start() {
    stops.forEach(f => f()); timers.forEach(clearTimeout); stops = []; timers = [];
    const subs = new Set(), acted = new Set();
    const room = A.Room.create({ name: 'Intercambio de fin de año', budget: 'Hasta $15', date: '2027-01-08' }, String(100000 + Math.floor(Math.random() * 9e5)), {
      rand: n => Math.floor(Math.random() * n), id: bytes, changed: () => { subs.forEach(f => f()); bots(); },
    });
    const later = (f, ms) => timers.push(setTimeout(f, ms));
    const conn = token => ({
      demo: true,
      send: async (t, d) => room.act(token, t, d),
      listen(cb) { const f = () => { const v = room.view(token); if (v) cb(v); else { subs.delete(f); phone('El anfitrión te quitó de la sala.'); } }; subs.add(f); f(); return () => subs.delete(f); },
    });
    const crew = [];
    function bots() {
      const d = room.d, once = (k, f, ms) => { if (!acted.has(k)) { acted.add(k); later(f, ms); } };
      if (d.phase === 'lobby') acted.clear();
      crew.forEach((b, i) => {
        if (!room.has(b)) return;
        if (d.phase === 'question') once(b + 'q' + d.quiz.i, () => { if (d.phase !== 'question') return; const o = d.quiz.rounds[d.quiz.i].options; room.act(b, 'answer', { id: o[Math.floor(Math.random() * o.length)] }); }, 2500 + Math.random() * 6000);
        if (d.phase === 'drawn') once(b + 'o', () => room.act(b, 'open'), 1500 + i * 1300);
      });
    }
    function add([name, avatar, fact, wishes]) {
      const r = room.join({ name, avatar }); if (r.error) return;
      crew.push(r.token); room.setOnline(room.byToken(r.token).id, true); room.act(r.token, 'profile', { fact, wishes });
    }
    function phone(note) {
      A.joinForm($('phone'), { askPin: false, note: note ? `<p>${A.esc(note)}</p>` : '', onJoin: async d => {
        const r = room.join(d); if (r.error) return r;
        room.setOnline(room.byToken(r.token).id, true);
        stops.push(A.mountGame($('phone'), conn(r.token)));
      } });
    }
    BOTS.slice(0, 3).forEach(add);
    stops.push(A.mountGame($('host'), conn(room.d.hostToken)));
    phone();
    later(() => add(BOTS[3]), 1800); later(() => add(BOTS[4]), 3600);
  }
  $('reset').onclick = start;
  start();
}
