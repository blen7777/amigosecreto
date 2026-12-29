/* Conexión con el servidor, página de inicio y sesiones guardadas en este navegador. */
{
  const A = window.AmigoSecreto, root = document.getElementById('root');
  const post = async (path, body) => {
    try { const r = await fetch('/api/' + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); return await r.json(); }
    catch { return { error: 'No hay conexión con el servidor. Intenta de nuevo.' }; }
  };
  const read = (st, k, d) => { try { return JSON.parse(st.getItem(k)) ?? d; } catch { return d; } };
  const write = (st, k, v) => { try { st.setItem(k, JSON.stringify(v)); } catch { /* sin almacenamiento: queda el enlace personal */ } };
  const saved = () => read(localStorage, 'as_salas', []);
  const forget = t => { write(localStorage, 'as_salas', saved().filter(x => x.token !== t)); write(sessionStorage, 'as_actual', null); };
  let base = location.origin, unmount;

  const offline = document.createElement('div');
  offline.className = 'offline'; offline.setAttribute('role', 'status');
  document.body.append(offline);
  const online = ok => { offline.textContent = ok ? '' : 'Sin conexión. Reconectando…'; };

  function enter(ses) {
    write(localStorage, 'as_salas', [ses, ...saved().filter(x => x.token !== ses.token)].slice(0, 8));
    write(sessionStorage, 'as_actual', ses);
    history.replaceState(null, '', '/'); // la clave no debe quedar a la vista en el proyector
    if (unmount) unmount();
    let deleting = false;
    unmount = A.mountGame(root, {
      joinUrl: `${base}/?pin=${ses.pin}`,
      link: () => `${base}/#${ses.pin}.${ses.token}`,
      exit() {
        if (!saved().some(x => x.token === ses.token)) return 'Este navegador no guarda salas. Copia tu enlace antes de cerrar la página.';
        write(sessionStorage, 'as_actual', null);
        home('Saliste de la sala. Puedes volver desde «Tus salas».');
      },
      send: (type, data) => { if (type === 'destroy') deleting = true; return post('act', { pin: ses.pin, token: ses.token, type, data }); },
      listen(cb, onReact) {
        let es, retry, wait = 1000;
        const open = () => {
          es = new EventSource(`/api/live?pin=${ses.pin}&token=${ses.token}`);
          es.onopen = () => { wait = 1000; online(true); };
          es.onmessage = e => cb(JSON.parse(e.data));
          es.addEventListener('react', e => onReact(JSON.parse(e.data)));
          es.onerror = () => { // reconecta solo si se corta la red, pero no si el servidor responde con error (502 al reiniciar)
            online(false);
            if (es.readyState === EventSource.CLOSED) { clearTimeout(retry); retry = setTimeout(open, wait); wait = Math.min(wait * 2, 15000); }
          };
          es.addEventListener('gone', gone);
        };
        const stop = () => { clearTimeout(retry); es.close(); online(true); };
        const gone = () => { stop(); forget(ses.token); home(deleting ? 'Sala borrada.' : 'Esa sala ya no existe, el anfitrión te quitó o entraste desde otro celular.'); };
        open();
        return stop;
      },
    });
  }

  function home(msg = '', pin = '') {
    if (unmount) { unmount(); unmount = null; }
    const mine = saved();
    root.className = 'app';
    root.innerHTML = `<div class="screen t-red home"><main><section class="hero"><h1>Amigo secreto</h1><p>Un sorteo en vivo: tú proyectas la sala, cada quien juega desde su celular.</p><div class="shelf">${[0, 3, 1, 2, 6].map(i => A.gift(i)).join('')}</div></section>
      <section class="doors"><p class="msg" role="status"></p><form class="card" id="go"><label>PIN de la sala<input id="pin" name="pin" inputmode="numeric" autocomplete="off" maxlength="7" class="pinbox"></label><button>Entrar</button></form>
      <form class="card" id="new"><h2>Crear una sala</h2><label>Nombre del evento<input id="ev" name="name" maxlength="40" placeholder="Intercambio de la oficina"></label><div class="two"><label>Día de entrega<input id="da" name="date" type="date"></label><label>Hora<input name="time" type="time"></label><label>Lugar<input name="place" maxlength="60" placeholder="Sala de juntas"></label><label>Presupuesto<input id="bu" name="budget" maxlength="30" placeholder="Hasta $15"></label></div><small>Todo esto es opcional y se puede cambiar después.</small><button>Crear sala</button></form>
      ${mine.length ? `<div class="card"><h2>Tus salas</h2>${mine.map((m, i) => `<button type="button" class="ghost" data-i="${i}">${m.host ? 'Anfitrión' : A.esc(m.name || 'Jugador')} · PIN ${A.esc(m.pin)}</button>`).join('')}</div>` : ''}<p class="legal"><a href="/privacidad.html">Privacidad: qué se guarda y quién lo ve</a></p></section></main></div>`;
    const say = t => { root.querySelector('.msg').textContent = t; };
    say(msg);
    root.querySelector('#go').onsubmit = e => { e.preventDefault(); join(e.target.pin.value); };
    root.querySelector('#new').onsubmit = async e => {
      e.preventDefault();
      const f = e.target.elements, r = await post('create', { name: f.name.value, budget: f.budget.value, date: f.date.value, time: f.time.value, place: f.place.value });
      r.error ? say(r.error) : enter({ ...r, host: true });
    };
    root.querySelectorAll('[data-i]').forEach(b => { b.onclick = () => enter(mine[b.dataset.i]); });
  }
  function join(pin) {
    A.joinForm(root, { pin, onJoin: async d => { const r = await post('join', d); if (!r.error) enter({ pin: d.pin, token: r.token, name: d.name }); return r; },
      onRecover: async d => { const r = await post('recover', d); if (!r.error) waiting(d, r); return r; } });
  }
  /* Espera a que el anfitrión apruebe. La clave ya está en este celular; al aprobar, empieza a servir. */
  function waiting(d, { token, code }) {
    root.innerHTML = `<div class="screen t-night phone"><main><div class="solo"><h2>Pídele al anfitrión que te apruebe</h2><p>Tiene que abrir la sala y ver este código:</p><strong class="pts">${code}</strong><p>Deja esta página abierta. Al aprobarte, tu celular anterior quedará fuera.</p><button type="button" class="ghost">Cancelar</button></div></main></div>`;
    let timer;
    const ask = async () => {
      const r = await post('claim', { pin: d.pin, token });
      if (timer === null) return;
      if (r.state === 'ok') return enter({ pin: d.pin, token, name: d.name });
      if (r.state === 'no') return home('El anfitrión no aprobó la solicitud, o ya venció.');
      timer = setTimeout(ask, 2000);
    };
    timer = setTimeout(ask, 2000);
    root.querySelector('button').onclick = () => { clearTimeout(timer); timer = null; home(); };
  }

  (async () => {
    if (['localhost', '127.0.0.1'].includes(location.hostname)) { // el QR debe llevar la IP que ven los celulares
      try { base = (await (await fetch('/api/info')).json()).url; } catch { /* se queda la dirección actual */ }
    }
    const link = location.hash.match(/^#(\d{6})\.([0-9a-f]{32})$/), pin = new URLSearchParams(location.search).get('pin');
    const now = read(sessionStorage, 'as_actual', null), known = pin && saved().find(x => x.pin === pin && !x.host);
    if (link) { const old = saved().find(x => x.token === link[2]); enter(old || { pin: link[1], token: link[2] }); }
    else if (known) enter(known);
    else if (pin) join(pin);
    else if (now) enter(now);
    else home();
  })();
}
