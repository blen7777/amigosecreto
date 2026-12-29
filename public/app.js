/* Interfaz. mountGame(root, conn) pinta el estado que llega del motor; sirve igual para servidor y demo.
   conn = { send(tipo, datos) -> Promise<{ok|error}>, listen(cb), link(), joinUrl, demo } */
(function (out) {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const plural = (n, a, b) => `${n} ${n === 1 ? a : b}`;

  /* ---------- dibujos ---------- */
  const SKIN = [['#ff8fab', '#7a0f2b'], ['#ffd23f', '#0b6b62'], ['#4cc9b0', '#0b4f4a'], ['#5b8def', '#ffd23f'], ['#ff9f43', '#5a2a00'], ['#fff3e6', '#1d56c9'],
    ['#b07cf0', '#ffe08a'], ['#9ad14b', '#25521a'], ['#ff6f59', '#fff3e6'], ['#7fd6ff', '#0b3c7a'], ['#f7b2d9', '#5b2a86'], ['#c98b5a', '#fff3e6']];
  const EYES = ['<circle cx="42" cy="76" r="5"/><circle cx="78" cy="76" r="5"/>',
    '<path d="M36 78q6-9 12 0M72 78q6-9 12 0" fill="none" stroke="#2a0a12" stroke-width="4" stroke-linecap="round"/>',
    '<circle cx="42" cy="75" r="8" fill="#fff"/><circle cx="78" cy="75" r="8" fill="#fff"/><circle cx="44" cy="76" r="4"/><circle cx="76" cy="76" r="4"/>',
    '<circle cx="42" cy="76" r="5"/><path d="M72 77h13" stroke="#2a0a12" stroke-width="4" stroke-linecap="round"/>'];
  const MOUTH = ['<path d="M50 88q10 10 20 0" fill="none" stroke="#2a0a12" stroke-width="4" stroke-linecap="round"/>', '<path d="M49 87h22q-2 13-11 13t-11-13z"/>', '<circle cx="60" cy="92" r="5"/>'];
  const DOTS = '<g fill="#fff" opacity=".45"><circle cx="30" cy="62" r="4"/><circle cx="31" cy="100" r="4"/><circle cx="88" cy="60" r="4"/><circle cx="91" cy="99" r="4"/></g>';
  const LINES = '<path d="M24 100l10 10M22 58l8-6M98 60l-8-8M98 98l-12 12" stroke="#fff" stroke-width="5" opacity=".45"/>';
  function gift(i, open) {
    const [box, bow] = SKIN[i % SKIN.length] || SKIN[0];
    const lid = `<g class="lid"><path d="M60 32C40 4 18 14 30 26q8 8 30 8 22 0 30-8c12-12-10-22-30 6z" fill="${bow}"/><rect x="14" y="32" width="92" height="19" rx="5" fill="${box}"/><rect x="14" y="44" width="92" height="7" rx="3" opacity=".14"/><rect x="52" y="32" width="16" height="19" fill="${bow}"/></g>`;
    return `<svg class="gift${open ? ' open' : ''}" viewBox="0 0 120 124" aria-hidden="true"><ellipse cx="60" cy="118" rx="44" ry="5" opacity=".22"/><rect x="20" y="48" width="80" height="68" rx="8" fill="${box}"/>${i % 3 === 0 ? DOTS : i % 3 === 1 ? LINES : ''}<path d="M88 48h4a8 8 0 0 1 8 8v52a8 8 0 0 1-8 8h-4z" opacity=".13"/><rect x="54" y="48" width="12" height="16" fill="${bow}"/><rect x="54" y="104" width="12" height="12" fill="${bow}"/><g fill="#2a0a12">${EYES[i % 4]}${MOUTH[i % 5 % 3]}</g>${lid}</svg>`;
  }
  const SHAPE = ['M12 1l3.2 7.2 7.8.8-5.9 5.2 1.7 7.7L12 18l-6.8 3.9 1.7-7.7L1 9l7.8-.8z', // estrella
    'M12 2a7 7 0 0 0-7 7v6l-2 3h18l-2-3V9a7 7 0 0 0-7-7zM9 20a3 3 0 0 0 6 0z', // campana
    'M12 21C2 14 1 10 1 7.500a5.500 5.500 0 0 1 11-1 5.500 5.500 0 0 1 11 1C23 10 22 14 12 21z', // corazón
    'M12 1l6 8h-3l5 7h-6v6h-4v-6H4l5-7H6z']; // árbol
  const shape = i => `<svg class="shape" viewBox="0 0 24 24" aria-hidden="true"><path d="${SHAPE[i]}" fill="currentColor"/></svg>`;
  const confetti = () => `<div class="confetti" aria-hidden="true">${Array.from({ length: 46 }, (_, i) =>
    `<i style="left:${(i * 37) % 100}%;background:${['#ffd23f', '#fff3e6', '#4cc9b0', '#ff8fab', '#5b8def'][i % 5]};animation-delay:${(i % 12) * .12}s;animation-duration:${2.4 + (i % 7) * .3}s"></i>`).join('')}</div>`;

  /* ---------- sonido (solo en la pantalla del anfitrión) ---------- */
  let ac;
  const note = (f, at = 0, len = .16, type = 'triangle', vol = .16) => {
    if (!ac) return;
    const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime + at;
    o.type = type; o.frequency.value = f;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.001, t + len);
    o.connect(g).connect(ac.destination); o.start(t); o.stop(t + len);
  };
  const SOUND = {
    join: () => { note(620); note(930, .08); },
    question: () => [392, 523, 659].forEach((f, i) => note(f, i * .1)),
    answer: () => [523, 659, 784].forEach((f, i) => note(f, i * .07, .3)),
    drawing: () => { for (let i = 0; i < 60; i++) note(90 + i * 2, i * .1, .07, 'square', .05); },
    fanfare: () => [523, 523, 523, 698, 880].forEach((f, i) => note(f, i * .15, i > 2 ? .5 : .14)),
  };

  /* ---------- piezas ---------- */
  const person = (p, extra = '', cls = '') => `<li class="person ${cls}">${gift(p.avatar)}<b>${esc(p.name)}</b>${extra}</li>`;
  const btn = (act, label, cls = '', attrs = '') => `<button type="button" data-do="${act}" class="${cls}" ${attrs}>${label}</button>`;
  const wa = (text, label) => `<a class="wa" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(text)}">${label}</a>`;
  const keep = (s, u) => u.self ? wa(`Mi enlace personal para volver a «${s.name}». No lo compartas: ${u.self}`, 'Guardar mi enlace en WhatsApp') + btn('link', 'Copiar mi enlace para volver', 'text') : '';
  /* Días de calendario que faltan, según el reloj de quien mira. */
  function left(iso) {
    if (!iso) return '';
    const [y, m, d] = iso.split('-').map(Number), n = new Date(), days = Math.round((new Date(y, m - 1, d) - new Date(n.getFullYear(), n.getMonth(), n.getDate())) / 864e5);
    return days < 0 ? '' : days === 0 ? '¡La entrega es hoy!' : days === 1 ? '¡La entrega es mañana!' : `Faltan ${days} días`;
  }
  const hour = t => new Date(2000, 0, 1, ...t.split(':').map(Number)).toLocaleTimeString('es', { hour: 'numeric', minute: '2-digit', hour12: true });
  const when = s => [s.date && day(s.date), s.time && hour(s.time)].filter(Boolean).join(', ');
  const rules = s => (left(s.date) ? `<b class="left">${left(s.date)}</b>` : '')
    + [when(s) && `Entrega: ${esc(when(s))}`, s.place && `Lugar: ${esc(s.place)}`, s.budget && `Presupuesto: ${esc(s.budget)}`].filter(Boolean).map(t => `<span>${t}</span>`).join('');
  const event = s => `<details class="excl"><summary>Datos de la entrega</summary><form data-form="info"><label>Día<input type="date" name="date" value="${esc(s.date)}"></label><label>Hora<input type="time" name="time" value="${esc(s.time)}"></label><label>Lugar<input name="place" maxlength="60" value="${esc(s.place)}"></label><label>Presupuesto<input name="budget" maxlength="30" value="${esc(s.budget)}"></label><button>Guardar</button></form></details>`;
  const wishes = f => f.wishes.map((w, i) => {
    const url = /^https?:\/\//.test(f.links[i] || '') && f.links[i], site = url && new URL(url).hostname.replace(/^www\./, '');
    return `<li>${url ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(w)}<small>Ver en ${esc(site)} ↗</small></a>` : esc(w)}</li>`;
  }).join('');
  function day(iso) {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'long' });
  }
  const board = top => {
    const max = Math.max(1, ...top.map(p => p.score));
    return `<ol class="board">${top.map(p => `<li>${gift(p.avatar)}<b>${esc(p.name)}</b><span class="bar"><i style="width:${p.score / max * 100}%"></i></span><em>${p.score}</em></li>`).join('')}</ol>`;
  };
  function qr(text) {
    if (!text || !window.qrcode) return '<p class="noqr">Aquí aparece el código QR en la versión real</p>';
    const q = window.qrcode(0, 'M'); q.addData(text); q.make();
    const n = q.getModuleCount(); let d = '';
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`;
    return `<svg viewBox="-3 -3 ${n + 6} ${n + 6}" role="img" aria-label="Código QR para entrar a la sala" shape-rendering="crispEdges"><path d="${d}" fill="#2a0a12"/></svg>`;
  }
  const options = (q, tag) => `<div class="opts">${q.options.map((o, i) => {
    const right = q.author === o.id, state = q.author ? (right ? 'right' : 'wrong') : '';
    return `<${tag} class="opt o${i} ${state} ${q.picked === o.id ? 'picked' : ''}" ${tag === 'button' ? `type="button" data-do="answer" data-id="${esc(o.id)}"` : ''}>${shape(i)}<b>${esc(o.name)}</b>${q.counts ? `<em>${q.counts[i]}</em>` : ''}</${tag}>`;
  }).join('')}</div>`;

  /* ---------- pantallas del anfitrión: [clave, tono, estructura fija, partes que cambian] ---------- */
  const HOST = {
    lobby(s, u, conn) {
      const url = conn.joinUrl || '', pick = `<option value="">Persona…</option>` + s.players.map(p => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('');
      const facts = s.players.filter(p => p.ready).length;
      const why = s.count < 3 ? 'Faltan personas: se necesitan al menos 3.' : !s.possible ? 'Con esas restricciones no hay sorteo posible. Quita alguna.' : `${plural(facts, 'persona ya escribió', 'personas ya escribieron')} su dato curioso.`;
      return ['', 'red', `<section class="invite"><div><p>Entra en <b>${esc(url.replace(/^https?:\/\//, '').replace(/\/\?.*$/, '') || 'la dirección del juego')}</b> con este PIN</p><strong class="pin">${s.pin.slice(0, 3)} ${s.pin.slice(3)}</strong><p class="info" data-p="info"></p><div data-p="wa"></div></div><div class="qr">${qr(url)}</div></section>
        <section class="floor"><ul class="crowd" data-p="crowd"></ul></section>
        <footer class="bar-end"><p data-p="why" role="status"></p><div class="acts" data-p="acts"></div>
        <details class="excl"><summary data-p="exn"></summary><p>Dos personas de esta lista nunca se tocarán entre sí: parejas, hermanos, jefe y asistente.</p><form data-form="exclude"><label>Primera<select name="a" data-p="pa"></select></label><label>Segunda<select name="b" data-p="pb"></select></label><button>Agregar</button></form><ul class="chips" data-p="chips"></ul></details>${event(s)}</footer>`,
      {
        info: rules(s),
        wa: url ? wa(`Te invito a «${s.name}» 🎁\nEntra aquí: ${url}\nPIN: ${s.pin}${when(s) ? `\nEntrega: ${when(s)}` : ''}${s.place ? `\nLugar: ${s.place}` : ''}`, 'Invitar por WhatsApp') : '',
        crowd: s.players.map(p => person(p, `<small>${p.online ? (p.ready ? 'Listo' : 'Escribiendo…') : 'Sin conexión'}</small>${btn('kick', '×', 'kick', `data-id="${esc(p.id)}" data-sure="¿Quitar?" aria-label="Quitar a ${esc(p.name)}"`)}`, (u.seen.has(p.id) ? '' : 'pop ') + (p.online ? '' : 'off'))).join('') || '<li class="empty">Esperando a la primera persona…</li>',
        why: (s.closed ? '<b>🔒 Entrada cerrada: nadie más puede entrar.</b><br>' : '') + why,
        acts: (s.count || s.closed ? btn('lock', s.closed ? 'Abrir la entrada' : 'Cerrar la entrada', 'text', s.closed ? '' : 'data-on="1"') : '') + btn('quiz', 'Jugar «¿Quién lo escribió?»', 'ghost', s.count < 3 || !facts ? 'disabled' : '') + btn('draw', 'Sortear ahora', '', s.count < 3 || !s.possible ? 'disabled' : ''),
        exn: `Quién no puede tocarle a quién (${s.excl.length})`, pa: pick, pb: pick,
        chips: s.excl.map(([a, b]) => `<li>${esc(a.name)} y ${esc(b.name)} ${btn('include', '×', 'kick', `data-a="${esc(a.id)}" data-b="${esc(b.id)}" aria-label="Quitar restricción"`)}</li>`).join(''),
      }];
    },
    question: s => [s.quiz.n, 'yellow', `<div class="qhead"><p>Ronda ${s.quiz.n} de ${s.quiz.total} · ¿Quién lo escribió?</p><div class="clock"><i style="animation-duration:${s.quiz.left}ms"></i></div></div>
      <blockquote>${esc(s.quiz.text)}</blockquote>${options(s.quiz, 'div')}<footer class="bar-end"><p data-p="n" role="status"></p><div class="acts">${btn('next', 'Cerrar respuestas', 'ghost', `data-from="question${s.quiz.n}"`)}</div></footer>`,
      { n: `<span data-clock></span> s · Respondieron ${s.quiz.answered} de ${s.quiz.voters}` }],
    answer: s => [s.quiz.n, 'yellow', `<div class="qhead"><p>Lo escribió <b>${esc((s.quiz.options.find(o => o.id === s.quiz.author) || {}).name)}</b></p></div><blockquote class="small">${esc(s.quiz.text)}</blockquote>${options(s.quiz, 'div')}${board(s.top.slice(0, 3))}
      <footer class="bar-end"><p></p><div class="acts">${btn('next', s.quiz.n < s.quiz.total ? 'Siguiente ronda' : 'Ver el podio', '', `data-from="answer${s.quiz.n}"`)}</div></footer>`, {}],
    podium: s => ['', 'red', `${confetti()}<h2>Quien mejor conoce al grupo</h2><ol class="podium">${s.top.slice(0, 3).map(p => `<li>${gift(p.avatar)}<b>${esc(p.name)}</b><em>${p.score}</em></li>`).join('')}</ol>
      <footer class="bar-end"><p>Ahora sí: el sorteo.</p><div class="acts">${btn('reopen', 'Volver a la sala', 'ghost')}${btn('draw', 'Sortear')}</div></footer>`, {}],
    drawing: s => ['', 'night', `<div class="ring">${s.players.slice(0, 16).map((p, i, a) => `<span style="--a:${360 / a.length * i}deg">${gift(p.avatar)}</span>`).join('')}<strong data-count>5</strong></div><p class="mid">Mezclando los nombres…</p>`, {}],
    drawn(s) {
      const n = s.players.filter(p => p.opened).length;
      return ['', 'red', `${confetti()}<h2>Mira tu celular</h2><p class="mid">Tu amigo secreto está ahí. No lo digas en voz alta.</p><p class="mid info" data-p="info"></p><ul class="crowd wide" data-p="crowd"></ul>
        <footer class="bar-end"><p data-p="n" role="status"></p><div class="acts">${btn('reopen', 'Anular el sorteo', 'ghost', 'data-sure="¿Anular? Se borran las parejas"')}${btn('finale', 'Gran revelación', '', 'data-sure="¿Ya es el día? Se verán las parejas"')}</div>${event(s)}</footer>`,
      { info: rules(s), crowd: s.players.map(p => `<li class="person">${gift(p.avatar, p.opened)}<b>${esc(p.name)}</b><small>${p.opened ? 'Ya lo abrió' : p.online ? 'Sin abrir' : 'Sin conexión'}</small></li>`).join(''), n: `Ya vieron a quién le regalan: ${n} de ${s.count}<br>${s.got === s.count ? '¡Todos los regalos están listos!' : `Regalos listos: ${s.got} de ${s.count}`}<br>Apuestas de quién regala: ${s.bets} de ${s.count}` }];
    },
    finale(s) {
      const f = s.finale, last = f.pairs[f.pairs.length - 1], end = f.step === f.total * 2;
      const duo = (a, b) => `<div class="duo"><div>${gift(a.avatar)}<b>${esc(a.name)}</b></div><p>le regala a</p><div>${b ? gift(b.avatar) + `<b>${esc(b.name)}</b>` : '<span class="who">?</span><b>…</b>'}</div></div>`;
      const hits = f.pairs.filter(([a, , g]) => g && g.id === a.id), bets = f.pairs.filter(p => p[2]).length;
      const bet = ([a, b, g]) => !g ? '' : `<p class="mid bet">${g.id === a.id ? `🎯 ¡${esc(b.name)} lo adivinó!` : `${esc(b.name)} creía que era ${esc(g.name)}`}</p>`;
      return ['paso' + f.step, f.now ? 'night' : 'red', `${f.now ? '' : confetti()}${end ? '<h2>Todas las parejas</h2>' : f.now ? duo(f.now) : duo(...last) + bet(last)}${end && bets ? `<p class="mid bet">${hits.length ? `🎯 ${hits.length === 1 ? 'Adivinó quién le' : 'Adivinaron quién les'} regalaba: ${hits.map(p => esc(p[1].name)).join(', ')}` : 'Nadie adivinó quién le regalaba. ¡Qué bien guardaron el secreto!'}</p>` : ''}${end ? `<ul class="chain">${f.pairs.map(([a, b]) => `<li>${esc(a.name)} → ${esc(b.name)}</li>`).join('')}</ul>` : ''}
        <footer class="bar-end"><p>${f.pairs.length} de ${f.total} reveladas</p><div class="acts">${end ? btn('reopen', 'Jugar otra vez', '', 'data-sure="¿Borrar este sorteo?"') : btn('reveal', f.now ? 'Revelar' : f.pairs.length < f.total ? 'Siguiente' : 'Ver todas', '', `data-from="paso${f.step}"`)}</div></footer>`, {}];
    },
  };

  /* ---------- pantallas del celular ---------- */
  const wait = (s, title, text, tone = 'red') => ['', tone, `<div class="solo">${gift(s.me.avatar)}<h2>${title}</h2><p>${text}</p></div>`, {}];
  const PLAY = {
    lobby: (s, u) => u.game ? balloons(s, u.game) : profile(s, 'Ya estás dentro. Prepárate mientras llegan los demás.', u),
    question(s) {
      const q = s.quiz;
      if (q.mine) return [q.n, 'yellow', `<div class="solo">${gift(s.me.avatar)}<h2>¡Este dato es tuyo!</h2><p>Disimula: ganas 150 puntos por cada persona que falle.</p></div>`, {}];
      if (q.picked) return [q.n + 'x', 'yellow', `<div class="solo">${gift(s.me.avatar)}<h2>Respuesta enviada</h2><p>Dijiste ${esc((q.options.find(o => o.id === q.picked) || {}).name)}.</p></div>`, {}];
      return [q.n, 'yellow', `<div class="qhead"><p>¿Quién lo escribió? <span data-clock></span> s</p><div class="clock"><i style="animation-duration:${q.left}ms"></i></div></div><blockquote class="small">${esc(q.text)}</blockquote>${options(q, 'button')}`, {}];
    },
    answer(s) {
      const q = s.quiz, who = (q.options.find(o => o.id === q.author) || {}).name;
      const t = q.mine ? (q.pts ? 'Los despistaste' : 'Te conocen demasiado bien') : q.pts ? '¡Correcto!' : q.picked ? 'Casi' : 'Sin respuesta';
      return [q.n, q.pts ? 'teal' : 'night', `<div class="solo">${gift(s.me.avatar)}<h2>${t}</h2><p>${q.mine ? '' : `Lo escribió ${esc(who)}.`}</p><strong class="pts">+${q.pts}</strong><p>${s.me.score} puntos · lugar ${s.me.rank} de ${s.count}</p></div>`, {}];
    },
    podium: s => wait(s, `Lugar ${s.me.rank} de ${s.count}`, `${s.me.score} puntos. Ahora viene el sorteo: mira la pantalla.`),
    drawing: s => wait(s, 'Mezclando los nombres…', 'En un momento te llega tu regalo.', 'night'),
    drawn(s, u) {
      if (u.guessing && s.me.opened && s.friend) return guess(s);
      if (u.chat && s.me.opened && s.friend) return chat(s, u.chat);
      if (!s.me.opened || !s.friend) return ['shut', 'night', `<div class="solo"><h2>¿A quién le regalas?</h2>${btn('tap', gift(1), 'present', 'aria-label="Abrir el regalo"')}<p data-tap>Que nadie más vea tu pantalla. Tócalo 3 veces.</p></div>`, {}];
      if (u.covered) return ['cover', 'night', `<div class="solo">${gift(1)}<h2>Tu amigo secreto está guardado</h2>${btn('peek', 'Ver quién es')}<div data-p="in"></div><p class="info" data-p="info"></p></div>`, { in: inbox(s) + bet(s), info: rules(s) }];
      const f = s.friend;
      return ['open' + u.party, 'red', `${u.party ? confetti() : ''}<div class="solo friend"><p>Le regalas a</p>${gift(f.avatar)}<h2>${esc(f.name)}</h2><div class="wishes" data-p="w"></div><div data-p="got"></div><div class="acts" data-p="notes"></div><p class="info" data-p="info"></p><div class="acts">${btn('hide', 'Ocultar', 'ghost')}${btn('edit', 'Editar mis deseos', 'ghost')}</div>${keep(s, u)}</div>`,
        { info: rules(s), got: s.me.got ? `<p class="done"><b>✓ Regalo listo</b> ${btn('got', 'Todavía no', 'text')}</p>` : btn('got', 'Ya tengo el regalo', '', 'data-on="1"') + '<p><small>El anfitrión solo ve cuántos van, no quién.</small></p>',
          notes: btn('outbox', 'Mandarle una pista anónima' + fresh(s.notesOut), 'ghost') + inbox(s) + bet(s), w: f.wishes.length ? `<b>Le gustaría</b><ul>${wishes(f)}</ul>` : '<p>Todavía no ha escrito deseos. Si los agrega, aparecerán aquí.</p>' }];
    },
    finale(s) {
      const mine = s.finale.pairs.find(p => p[1].id === s.me.id);
      return [mine ? 'yes' : 'no', mine ? 'red' : 'night', mine ? `${confetti()}<div class="solo"><p>Tu amigo secreto era</p>${gift(mine[0].avatar)}<h2>${esc(mine[0].name)}</h2>${mine[2] ? `<p>${mine[2].id === mine[0].id ? '🎯 <b>¡Lo adivinaste!</b>' : `Tú creías que era ${esc(mine[2].name)}.`}</p>` : ''}</div>` : `<div class="solo">${gift(s.me.avatar)}<h2>Mira la pantalla</h2><p>Están por revelar quién te regala.</p>${s.me.guess ? `<p>Tu apuesta: <b>${esc(s.me.guess.name)}</b></p>` : ''}</div>`, {}];
    },
  };
  const fresh = n => n.unread > 0 ? ` <span class="new">${plural(n.unread, 'nuevo', 'nuevos')}</span>` : '';
  const inbox = s => s.notesIn.list.length ? btn('inbox', 'Quien te regala te escribió' + fresh(s.notesIn), 'ghost') : '';
  const bet = s => btn('guessing', s.me.guess ? 'Ver o cambiar mi apuesta' : 'Adivina quién te regala', 'ghost');
  const guess = s => ['apuesta', 'night', `<div class="chat"><h2>¿Quién te regala?</h2><p>Toca a una persona. Nadie verá tu apuesta hasta la revelación, y puedes cambiarla antes.</p><p role="status" data-p="mine"></p><ul class="bets" data-p="bets"></ul>${btn('unguess', 'Volver', 'text')}</div>`,
    { mine: s.me.guess ? `Tu apuesta: <b>${esc(s.me.guess.name)}</b>` : 'Todavía no has apostado.',
      bets: s.others.map(p => { const on = !!s.me.guess && s.me.guess.id === p.id; return `<li>${btn('guess', gift(p.avatar) + `<b>${esc(p.name)}</b>`, on ? 'on' : '', `data-id="${esc(p.id)}" aria-pressed="${on}"`)}</li>`; }).join('') }];
  function chat(s, side) {
    const mineOut = side === 'out', n = mineOut ? s.notesOut : s.notesIn, name = esc(s.friend.name);
    const empty = 'Todavía no hay mensajes. Prueba con: «Pista: hoy nos saludamos».';
    return ['chat' + side + n.closed, 'night', `<div class="chat"><h2>${mineOut ? 'Pistas para ' + name : 'Quien te regala dice…'}</h2><p>${mineOut ? `${name} no verá quién escribe. ¡No firmes!` : 'No sabrás quién es hasta la revelación. Puedes contestarle.'}</p>
      <ul class="notes" data-p="list" aria-live="polite"></ul>
      ${n.closed ? `<p><b>${mineOut ? name + ' prefiere no recibir más pistas.' : 'Ya no recibes pistas.'}</b></p>` : `<form data-form="note" data-side="${side}"><textarea name="text" rows="2" maxlength="200" aria-label="Mensaje" placeholder="${mineOut ? 'Una pista, sin tu nombre' : 'Contéstale…'}"></textarea><button>Enviar</button></form>`}
      ${mineOut ? '' : btn('mute', n.closed ? 'Volver a recibir pistas' : 'No recibir más pistas', 'text', n.closed ? '' : 'data-sure="¿Seguro?"')}${btn('unchat', 'Volver', 'text')}</div>`,
    { list: n.list.map(m => `<li class="${m.mine ? 'mine' : ''}"><small>${m.mine ? 'Tú' : mineOut ? name : 'Anónimo'}</small>${esc(m.text)}</li>`).join('') || `<li class="none">${empty}</li>` }];
  }
  function balloons(s, g) {
    const end = g.over, fell = end && !g.won;
    return ['globos' + g.round + (end ? 'fin' : ''), fell ? 'night' : 'teal', `${g.won ? confetti() : ''}<div class="wait"><p class="hint">Pista: <b>${esc(g.hint)}</b></p><div class="sky ${fell ? 'fell' : ''}" data-p="sky"></div><p class="word" data-p="word"></p><p class="say" role="status" data-p="say"></p>
      ${end ? btn('again', 'Otra palabra') : `<div class="keys">${out.KEYS.map(l => btn('letter', l, g.used.includes(l) ? (g.has(l) ? 'hit' : 'miss') : '', `data-l="${l}" ${g.used.includes(l) ? 'disabled' : ''}`)).join('')}</div>`}
      ${btn('quit', 'Volver a mis datos', 'text')}<small>Se cierra solo cuando el anfitrión empiece.</small></div>`,
    { sky: `<div class="globes" role="img" aria-label="Quedan ${plural(g.left, 'globo', 'globos')}">${Array.from({ length: out.LIVES }, (_, i) => `<i class="${i < g.left ? '' : i === g.left ? 'bang' : 'gone'}" style="--c:${SKIN[i][0]}"></i>`).join('')}</div>${gift(s.me.avatar)}`,
      word: g.letters().map(c => c === ' ' ? '<span class="gap"></span>' : `<span>${c || '&nbsp;'}</span>`).join(''), say: esc(g.msg) }];
  }
  function profile(s, intro, u) {
    const locked = s.phase !== 'lobby';
    return ['form', 'red', `<div class="me">${gift(s.me.avatar)}<div><h2>${esc(s.me.name)}</h2><p>${intro}</p></div></div><p class="info" data-p="info"></p>
      <form data-form="profile" class="card"><label ${locked ? 'hidden' : ''}>Un dato curioso sobre ti<textarea name="fact" rows="2" maxlength="120" placeholder="Una vez gané un concurso de comer pupusas">${esc(s.me.fact)}</textarea><small>Saldrá en la pantalla sin tu nombre, para que adivinen.</small></label>
      <fieldset><legend>Qué te gustaría recibir</legend>${[0, 1, 2].map(i => `<div class="wish"><input name="wish" maxlength="60" aria-label="Deseo ${i + 1}" placeholder="${['Café de especialidad', 'Una novela de misterio', 'Calcetines divertidos'][i]}" value="${esc(s.me.wishes[i])}"><input name="link" inputmode="url" autocomplete="off" maxlength="1500" aria-label="Enlace del deseo ${i + 1}" placeholder="Enlace (opcional)" value="${esc(s.me.links[i])}"></div>`).join('')}<small>Puedes pegar el enlace de una tienda. Solo lo verá quien te saque en el sorteo.</small></fieldset>
      <button>Guardar</button><p role="status" class="msg" data-saved></p></form>${locked ? '' : btn('play', 'Jugar mientras espero')}${keep(s, u)}`, { info: rules(s) }];
  }

  /* ---------- montaje ---------- */
  function mountGame(root, conn) {
    const u = { seen: new Set(), covered: true, party: '', editing: false, taps: 0, self: conn.link ? conn.link() : '' };
    let key, last = {}, s, endAt = 0, drawAt = 0, phase, sound = false, dirty = false, shownAt = 0;
    root.classList.add('app');
    root.innerHTML = '<div class="screen t-red"><p class="mid">Conectando…</p></div>';

    const say = (text, link) => {
      const t = root.querySelector('.toast'); if (!t) return;
      t.textContent = text; t.hidden = false;
      if (link) { const i = document.createElement('input'); i.readOnly = true; i.value = link; i.setAttribute('aria-label', 'Enlace'); t.append(i); i.select(); }
      clearTimeout(say.t); say.t = setTimeout(() => { t.hidden = true; }, link ? 15000 : 4000);
    };
    const send = async (type, data) => { const r = await conn.send(type, data); if (r.error) say(r.error); return r; };

    const values = f => ({ fact: f.fact.value, wishes: [...f.querySelectorAll('[name=wish]')].map(i => i.value), links: [...f.querySelectorAll('[name=link]')].map(i => i.value) });
    // Antes de quitar el formulario de la pantalla, guarda lo que la persona no alcanzó a guardar.
    function rescue() {
      const f = dirty && root.querySelector('[data-form=profile]');
      dirty = false;
      if (f) { const data = values(f); setTimeout(() => send('profile', data)); }
    }

    function paint(next) {
      s = next;
      const host = s.role === 'host';
      if (s.quiz) endAt = performance.now() + s.quiz.left;
      if (s.phase !== phase) {
        if (s.phase === 'drawing') { drawAt = performance.now() + 5500; u.taps = 0; u.covered = true; u.party = ''; }
        if (s.phase !== 'drawn') u.editing = false;
        if (s.phase !== 'lobby') u.game = null;
        if (s.phase !== 'drawn') u.chat = u.guessing = null;
        if (host && sound && phase) (SOUND[s.phase] || (['podium', 'drawn'].includes(s.phase) ? SOUND.fanfare : () => {}))();
        phase = s.phase;
      }
      const [k, tone, shell, parts] = host ? HOST[s.phase](s, u, conn)
        : u.editing ? profile(s, 'Quien te regala verá los cambios.', u) : PLAY[s.phase](s, u);
      const exit = conn.exit ? btn('exit', 'Salir', 'text') : '';
      const full = s.phase + '|' + k + (u.editing ? '|edit' : '');
      if (full !== key) {
        rescue();
        shownAt = performance.now();
        root.innerHTML = `<div class="screen t-${tone} ${host ? 'host' : 'phone'}"><header><b>${esc(s.name)}</b>${host ? `<span>PIN ${s.pin}</span>${btn('sound', sound ? 'Sonido: sí' : 'Sonido: no', 'text')}${conn.demo ? '' : btn('full', 'Pantalla completa', 'text') + btn('link', 'Mi enlace', 'text') + btn('destroy', 'Borrar sala', 'text', 'data-sure="¿Borrar? No se puede deshacer"')}${exit}` : u.editing ? btn('back', 'Volver', 'text') : `<span>${esc(s.me.name)}</span>${exit}`}</header>${host ? '<div class="claims" role="status" data-p="claims"></div>' : ''}<main>${shell}</main>${host ? '' : '<div class="react" data-p="react"></div>'}<div class="toast" role="status" hidden></div></div>`;
        root.append(floats);
        key = full; last = {};
      }
      if (!host) {
        const busy = u.editing || u.chat || u.guessing || (s.phase === 'question' && !s.quiz.mine && !s.quiz.picked);
        parts.react = s.stage && !busy ? out.REACTIONS.map((r, i) => btn('react', r, '', `data-e="${i}" aria-label="Mandar ${r} a la pantalla"`)).join('') : '';
        const n = u.chat === 'in' ? s.notesIn : u.chat && s.notesOut;
        if (n && n.unread > 0) setTimeout(() => send('seen', { side: u.chat }));
      }
      if (host) parts.claims = s.claims.map(c => `<div class="claim">${gift(c.avatar)}<p><b>${esc(c.name)}</b> pide volver a entrar desde otro celular. Aprueba solo si en su pantalla dice <b class="code">${c.code}</b></p><div class="acts">${btn('deny', 'Rechazar', 'ghost', `data-id="${esc(c.id)}"`)}${btn('grant', 'Aprobar', '', `data-id="${esc(c.id)}" data-sure="¿Viste el ${c.code} en su celular?"`)}</div></div>`).join('');
      for (const [n, html] of Object.entries(parts)) if (last[n] !== html) {
        const el = root.querySelector(`[data-p="${n}"]`), v = el.value;
        el.innerHTML = html; last[n] = html;
        if (v && el.tagName === 'SELECT') el.value = v;
      }
      if (host) s.players.forEach(p => { if (!u.seen.has(p.id)) { u.seen.add(p.id); if (sound) SOUND.join(); } });
      tick();
    }
    /* Reacciones que suben flotando por la pantalla del anfitrión. */
    const floats = document.createElement('div');
    floats.className = 'floats'; floats.setAttribute('aria-hidden', 'true');
    function float({ e, name }) {
      if (!out.REACTIONS[e] || floats.childElementCount > 40) return;
      const i = document.createElement('span'), who = document.createElement('small');
      i.textContent = out.REACTIONS[e]; who.textContent = name; i.append(who);
      i.style.left = 4 + Math.random() * 86 + '%'; i.style.setProperty('--tilt', Math.random() * 30 - 15 + 'deg');
      floats.append(i); setTimeout(() => i.remove(), 3500);
    }
    let today = new Date().toDateString();
    function tick() {
      const now = new Date().toDateString();
      if (now !== today) { today = now; if (s && !s.quiz) return paint(s); } // a medianoche cambia la cuenta regresiva
      root.querySelectorAll('[data-clock]').forEach(e => { e.textContent = Math.max(0, Math.ceil((endAt - performance.now()) / 1000)); });
      const c = root.querySelector('[data-count]');
      if (c) c.textContent = Math.max(1, Math.ceil((drawAt - performance.now()) / 1100));
    }
    const beat = setInterval(tick, 250);

    const LOCAL = {
      sound(b) { sound = !sound; if (sound) { ac = ac || new (window.AudioContext || window.webkitAudioContext)(); ac.resume(); SOUND.join(); } b.textContent = sound ? 'Sonido: sí' : 'Sonido: no'; },
      full() { const e = document.documentElement; (document.fullscreenElement ? document.exitFullscreen() : e.requestFullscreen ? e.requestFullscreen() : Promise.reject()).catch(() => say('Este navegador no permite pantalla completa.')); },
      async link() {
        if (!conn.link) return say('En la demo no hay enlace personal.');
        const l = conn.link();
        try { await navigator.clipboard.writeText(l); say('Enlace copiado. Es personal: no lo compartas.'); } catch { say('Copia y guarda este enlace. Es personal:', l); }
      },
      async tap(b) {
        u.taps++; b.classList.remove('shake'); void b.offsetWidth; b.classList.add('shake');
        if (navigator.vibrate) navigator.vibrate(40);
        const p = root.querySelector('[data-tap]');
        if (u.taps < 3) { p.textContent = u.taps === 1 ? 'Dos más…' : '¡Una más!'; return; }
        u.covered = false; u.party = '!';
        const r = await send('open'); if (r.error) { u.taps = 0; u.covered = true; }
      },
      peek() { u.covered = false; u.party = ''; paint(s); },
      hide() { u.covered = true; paint(s); },
      edit() { u.editing = true; paint(s); },
      exit() { const why = conn.exit(); if (why) say(why); },
      lock(b) { send('lock', { on: !!b.dataset.on }); },
      got(b) { send('got', { on: !!b.dataset.on }); },
      react(b) { b.classList.remove('sent'); void b.offsetWidth; b.classList.add('sent'); send('react', { e: +b.dataset.e }); },
      inbox() { u.chat = 'in'; paint(s); },
      outbox() { u.chat = 'out'; paint(s); },
      guessing() { u.guessing = true; paint(s); },
      unguess() { u.guessing = null; paint(s); },
      unchat() { u.chat = null; paint(s); },
      play() { u.game = u.balloons = u.balloons || new out.Balloons(); paint(s); },
      quit() { u.game = null; paint(s); },
      again() { u.game.next(); paint(s); },
      letter(b) {
        const g = u.game; if (!g.guess(b.dataset.l)) return;
        const hit = g.has(b.dataset.l);
        b.disabled = true; b.classList.add(hit ? 'hit' : 'miss');
        if (!hit && navigator.vibrate) navigator.vibrate(60);
        paint(s);
      },
      back() { u.editing = false; paint(s); },
    };
    const onClick = e => {
      const b = e.target.closest('[data-do]'); if (!b || b.disabled) return;
      const act = b.dataset.do;
      // El segundo toque de un doble clic no debe caer en el botón de la pantalla que acaba de aparecer.
      if (s.role === 'host' && !LOCAL[act] && performance.now() - shownAt < 700) return;
      if (b.dataset.sure && !b.dataset.armed) { // confirmar con un segundo toque
        const was = b.textContent; b.dataset.armed = performance.now(); b.textContent = b.dataset.sure;
        setTimeout(() => { if (b.isConnected) { delete b.dataset.armed; b.textContent = was; } }, 4000);
        return;
      }
      if (b.dataset.armed && performance.now() - b.dataset.armed < 600) return; // un doble clic no confirma
      if (LOCAL[act]) LOCAL[act](b); else send(act, { id: b.dataset.id, a: b.dataset.a, b: b.dataset.b, from: b.dataset.from });
    };
    const onSubmit = async e => {
      const f = e.target; if (!f.dataset.form) return;
      e.preventDefault();
      if (f.dataset.form === 'exclude') { const r = await send('exclude', { a: f.a.value, b: f.b.value }); if (!r.error) f.reset(); return; }
      if (f.dataset.form === 'info') {
        const r = await send('info', { date: f.date.value, time: f.time.value, place: f.place.value, budget: f.budget.value });
        if (!r.error) { f.parentElement.open = false; say('Guardado. Todos ven ya los datos nuevos.'); }
        return;
      }
      if (f.dataset.form === 'note') {
        const b = f.querySelector('button'); b.disabled = true;
        const r = await send('note', { side: f.dataset.side, text: f.text.value });
        b.disabled = false; if (!r.error) f.reset();
        return;
      }
      dirty = false;
      const r = await send('profile', values(f)); if (r.error) dirty = true;
      const m = f.querySelector('[data-saved]'); if (!r.error && m) m.textContent = r.bad && r.bad.length ? `Guardado, menos el enlace ${r.bad.join(' y el ')}: no es una dirección válida. Cópialo completo desde la tienda.` : 'Guardado. Puedes cambiarlo cuando quieras.';
    };
    const onInput = e => {
      const f = e.target.closest('[data-form=profile]'); if (!f) return;
      dirty = true; f.querySelector('[data-saved]').textContent = '';
    };
    root.addEventListener('input', onInput); root.addEventListener('click', onClick); root.addEventListener('submit', onSubmit);
    const stop = conn.listen(paint, float);
    return () => { rescue(); clearInterval(beat); root.removeEventListener('input', onInput); stop && stop(); root.removeEventListener('click', onClick); root.removeEventListener('submit', onSubmit); };
  }

  /* Formulario de entrada. onJoin({pin,name,avatar}) devuelve {error} si algo falla. */
  function joinForm(root, { pin = '', askPin = true, onJoin, onRecover, note = '' }) {
    const pick = Math.floor(Math.random() * SKIN.length);
    root.classList.add('app');
    root.innerHTML = `<div class="screen t-red phone"><main><form class="card join"><h2>Entrar a la sala</h2>${note}
      <label ${askPin ? '' : 'hidden'}>PIN de la sala<input name="pin" inputmode="numeric" autocomplete="off" maxlength="7" value="${esc(pin)}" class="pinbox"></label>
      <label>Tu nombre<input name="name" maxlength="18" autocomplete="given-name"></label>
      <fieldset class="faces"><legend>Tu personaje</legend>${SKIN.map((_, i) => `<label><input type="radio" name="avatar" value="${i}" ${i === pick ? 'checked' : ''} aria-label="Personaje ${i + 1}">${gift(i)}</label>`).join('')}</fieldset>
      <button>Entrar</button><p class="msg" role="alert"></p>${onRecover ? '<button type="button" class="text" data-recover>Ya estaba en esta sala</button><small>Si cambiaste de celular, escribe el mismo nombre de antes y pulsa aquí arriba.</small>' : ''}<small><a href="/privacidad.html" target="_blank">Qué se guarda y quién lo ve</a></small></form></main></div>`;
    const back = root.querySelector('[data-recover]');
    if (back) back.onclick = async () => {
      const f = back.form; back.disabled = true;
      const r = await onRecover({ pin: f.pin.value.replace(/\D/g, ''), name: f.elements.name.value });
      if (r && r.error) { back.disabled = false; f.querySelector('.msg').textContent = r.error; }
    };
    root.querySelector('form').addEventListener('submit', async e => {
      e.preventDefault();
      const f = e.target, b = f.querySelector('button'); b.disabled = true;
      const r = await onJoin({ pin: f.pin.value.replace(/\D/g, ''), name: f.elements.name.value, avatar: +f.avatar.value });
      if (r && r.error) { b.disabled = false; f.querySelector('.msg').textContent = r.error + (r.known && back ? ' Si eres tú, pulsa «Ya estaba en esta sala».' : ''); }
    });
  }

  Object.assign(out, { REACTIONS: ['🎉', '😂', '😱', '👏', '❤️'], mountGame, joinForm, gift, esc });
})(window.AmigoSecreto = window.AmigoSecreto || {});
